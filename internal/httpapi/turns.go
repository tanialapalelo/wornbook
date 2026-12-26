package httpapi

import (
	"context"
	"errors"
	"sync"
	"time"
)

// errBusy means too many uploads at once.
var errBusy = errors.New("too many uploads at once")

// turns lets each user do only so many things at a time; the others wait, for
// uploads before their body is read. Without it one account could fill the
// server's memory or hold every database connection.
type turns struct {
	each  int           // at a time for one user
	all   chan struct{} // for everyone together; nil is no limit
	mu    sync.Mutex
	users map[int64]*turn
}

func newTurns(each, all int) *turns {
	t := &turns{each: each, users: map[int64]*turn{}}
	if all > 0 {
		t.all = make(chan struct{}, all)
	}
	return t
}

type turn struct {
	free    chan struct{}
	holders int // having or waiting for the turn
}

// take waits for the user's turn. Call the returned function to end it; more
// than once is fine.
func (t *turns) take(ctx context.Context, user int64) (func(), error) {
	t.mu.Lock()
	u, ok := t.users[user]
	if !ok {
		u = &turn{free: make(chan struct{}, t.each)}
		t.users[user] = u
	}
	u.holders++
	t.mu.Unlock()

	leave := func() {
		t.mu.Lock()
		defer t.mu.Unlock()
		if u.holders--; u.holders == 0 {
			delete(t.users, user)
		}
	}
	select {
	case u.free <- struct{}{}:
	case <-ctx.Done():
		leave()
		return nil, ctx.Err()
	}
	back := func() { <-u.free; leave() }
	if t.all == nil {
		return sync.OnceFunc(back), nil
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	select {
	case t.all <- struct{}{}:
		return sync.OnceFunc(func() { <-t.all; back() }), nil
	case <-ctx.Done():
		back()
		return nil, errBusy
	}
}
