package httpapi

import (
	"context"
	"sync"
)

// turns lets each user upload one picture at a time; the others wait before
// their body is read. Without it one account could fill the server's memory
// with parallel uploads.
type turns struct {
	mu    sync.Mutex
	users map[int64]*turn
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
		u = &turn{free: make(chan struct{}, 1)}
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
		return sync.OnceFunc(func() { <-u.free; leave() }), nil
	case <-ctx.Done():
		leave()
		return nil, ctx.Err()
	}
}
