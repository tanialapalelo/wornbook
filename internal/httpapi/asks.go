package httpapi

import (
	"sync"
	"time"
)

const maxAsks = 40 // places looked for or chosen in an hour

// asks keeps one account from using up the weather calls all accounts share.
type asks struct {
	mu    sync.Mutex
	since time.Time
	users map[int64]int
}

func (a *asks) allow(user int64) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	if now := time.Now(); now.Sub(a.since) >= time.Hour {
		a.since, a.users = now, map[int64]int{}
	}
	a.users[user]++
	return a.users[user] <= maxAsks
}
