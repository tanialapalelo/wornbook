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

// deleteExpiredSessions keeps the table from growing forever.
func (r repository) deleteExpiredSessions(ctx context.Context, now time.Time) error {
	if _, err := r.db.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= $1`, now); err != nil {
		return fmt.Errorf("delete expired sessions: %w", err)
	}
	return nil
}
