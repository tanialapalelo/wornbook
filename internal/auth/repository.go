package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// User is an account.
type User struct {
	ID    int64
	Email string
}

type userRow struct {
	User
	passwordHash string
}

// repository is SQL only: it makes no decisions.
type repository struct {
	db *pgxpool.Pool
}

const uniqueViolation = "23505"

func (r repository) createUser(ctx context.Context, email, passwordHash string) (User, error) {
	var u User
	err := r.db.QueryRow(ctx,
		`INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email`,
		email, passwordHash).Scan(&u.ID, &u.Email)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == uniqueViolation {
		return User{}, ErrEmailTaken
	}
	if err != nil {
		return User{}, fmt.Errorf("insert user: %w", err)
	}
	return u, nil
}

// userByEmail returns errNoUser when there is no such account.
func (r repository) userByEmail(ctx context.Context, email string) (userRow, error) {
	return r.user(ctx, `SELECT id, email, password_hash FROM users WHERE email = $1`, email)
}

func (r repository) userByID(ctx context.Context, id int64) (userRow, error) {
	return r.user(ctx, `SELECT id, email, password_hash FROM users WHERE id = $1`, id)
}

func (r repository) user(ctx context.Context, query string, key any) (userRow, error) {
	var u userRow
	err := r.db.QueryRow(ctx, query, key).Scan(&u.ID, &u.Email, &u.passwordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return userRow{}, errNoUser
	}
	if err != nil {
		return userRow{}, fmt.Errorf("select user: %w", err)
	}
	return u, nil
}

// changePassword stores the new hash and swaps every login of the user for the
// new one, or for none, all or nothing. It returns ErrInvalidCredentials when the password
// is no longer the one in old.
func (r repository) changePassword(ctx context.Context, old userRow, hash string, login *Session) error {
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		done, err := tx.Exec(ctx, `UPDATE users SET password_hash = $1 WHERE id = $2 AND password_hash = $3`, hash, old.ID, old.passwordHash)
		if err != nil {
			return err
		}
		if done.RowsAffected() == 0 {
			return ErrInvalidCredentials
		}
		if _, err := tx.Exec(ctx, `DELETE FROM email_links WHERE email = $1`, old.Email); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1`, old.ID); err != nil || login == nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, hashToken(login.Token), old.ID, login.Expires)
		return err
	})
	if err != nil {
		return fmt.Errorf("change password: %w", err)
	}
	return nil
}

// createSession logs a user in, unless the password changed after it was
// checked: then it returns ErrInvalidCredentials. FOR SHARE waits for a change
// that is under way, and makes a later one wait, so that it ends this login too.
func (r repository) createSession(ctx context.Context, tokenHash []byte, user userRow, expires time.Time) error {
	done, err := r.db.Exec(ctx,
		`INSERT INTO sessions (token_hash, user_id, expires_at)
		 SELECT $1, id, $3 FROM users WHERE id = $2 AND password_hash = $4 FOR SHARE`,
		tokenHash, user.ID, expires, user.passwordHash)
	if err != nil {
		return fmt.Errorf("insert session: %w", err)
	}
	if done.RowsAffected() == 0 {
		return ErrInvalidCredentials
	}
	return nil
}

func (r repository) userBySession(ctx context.Context, tokenHash []byte, now time.Time) (User, error) {
	var u User
	err := r.db.QueryRow(ctx,
		`SELECT u.id, u.email
		   FROM sessions s JOIN users u ON u.id = s.user_id
		  WHERE s.token_hash = $1 AND s.expires_at > $2`, tokenHash, now).
		Scan(&u.ID, &u.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		return User{}, ErrNoSession
	}
	if err != nil {
		return User{}, fmt.Errorf("select session: %w", err)
	}
	return u, nil
}

func (r repository) deleteSession(ctx context.Context, tokenHash []byte) error {
	if _, err := r.db.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, tokenHash); err != nil {
		return fmt.Errorf("delete session: %w", err)
	}
	return nil
}

// deleteExpired keeps the logins and links from staying forever.
func (r repository) deleteExpired(ctx context.Context, now time.Time) error {
	if _, err := r.db.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= $1`, now); err != nil {
		return fmt.Errorf("delete expired sessions: %w", err)
	}
	if _, err := r.db.Exec(ctx, `DELETE FROM email_links WHERE expires_at <= $1`, now); err != nil {
		return fmt.Errorf("delete expired links: %w", err)
	}
	return nil
}

// createLink stores a link.
func (r repository) createLink(ctx context.Context, tokenHash []byte, email string, expires time.Time) error {
	if _, err := r.db.Exec(ctx, `INSERT INTO email_links (token_hash, email, expires_at) VALUES ($1, $2, $3)`, tokenHash, email, expires); err != nil {
		return fmt.Errorf("insert link: %w", err)
	}
	return nil
}

func (r repository) linkEmail(ctx context.Context, tokenHash []byte, now time.Time) (string, error) {
	var email string
	err := r.db.QueryRow(ctx, `SELECT email FROM email_links WHERE token_hash = $1 AND expires_at > $2`, tokenHash, now).Scan(&email)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrLink
	}
	if err != nil {
		return "", fmt.Errorf("select link: %w", err)
	}
	return email, nil
}

// useLink uses a link up, all or nothing: it sets the password of its account
// or makes one, as long as there are fewer than most, and swaps every login for
// the given one.
func (r repository) useLink(ctx context.Context, tokenHash []byte, passwordHash, box string, most int, now time.Time, login Session) (User, error) {
	var u User
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		// One at a time, or two links could both make the last account.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('accounts'))`); err != nil {
			return err
		}
		err := tx.QueryRow(ctx, `DELETE FROM email_links WHERE token_hash = $1 AND expires_at > $2 RETURNING email`, tokenHash, now).Scan(&u.Email)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrLink
		}
		if err != nil {
			return err
		}
		err = tx.QueryRow(ctx, `UPDATE users SET password_hash = $2 WHERE email = $1 RETURNING id`, u.Email, passwordHash).Scan(&u.ID)
		if errors.Is(err, pgx.ErrNoRows) {
			var have int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&have); err != nil {
				return err
			}
			if have >= most {
				return ErrFull
			}
			err = tx.QueryRow(ctx, `INSERT INTO users (email, password_hash, mailbox) VALUES ($1, $2, $3)
				ON CONFLICT (mailbox) DO NOTHING RETURNING id`, u.Email, passwordHash, box).Scan(&u.ID)
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrMailbox
			}
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM email_links WHERE email = $1`, u.Email); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM sessions WHERE user_id = $1`, u.ID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, hashToken(login.Token), u.ID, login.Expires)
		return err
	})
	if err != nil {
		return User{}, fmt.Errorf("use link: %w", err)
	}
	return u, nil
}

// deleteUser takes everything with it: the other tables point at users with ON
// DELETE CASCADE. It fails when the password is no longer the one that was
// checked.
func (r repository) deleteUser(ctx context.Context, user userRow) error {
	err := pgx.BeginFunc(ctx, r.db, func(tx pgx.Tx) error {
		done, err := tx.Exec(ctx, `DELETE FROM users WHERE id = $1 AND password_hash = $2`, user.ID, user.passwordHash)
		if err != nil {
			return err
		}
		if done.RowsAffected() == 0 {
			return ErrInvalidCredentials
		}
		_, err = tx.Exec(ctx, `DELETE FROM email_links WHERE email = $1`, user.Email)
		return err
	})
	if err != nil {
		return fmt.Errorf("delete user: %w", err)
	}
	return nil
}
