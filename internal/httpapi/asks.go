package httpapi

import (
	"sync"
	"time"
)

// What one account may do in an hour.
const (
	maxAsks     = 40  // places looked for or chosen
	maxPictures = 400 // stored; a whole wardrobe at once is fine
	maxSamples  = 10  // times the examples come or go: 18 pictures each
)

// asks keeps one account from using up what all accounts share.
type asks struct {
	most  int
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
	return a.users[user] <= a.most
}
