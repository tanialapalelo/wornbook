package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"math/bits"
	"sync"
	"time"
)

// PuzzleBits is how many zero bits an answer needs: about 260,000 tries, a
// second or so in a browser, but a cost for whoever wants to send thousands.
const PuzzleBits = 18

const (
	puzzleLife = 30 * time.Minute
	puzzleHead = 8 + 16 // when it was made, and something random
)

// puzzles hands out small sums a browser solves before an email is sent. It
// slows bots down without a captcha of another company. Nothing is stored
// until a puzzle is used, so asking for many costs the server nothing.
type puzzles struct {
	secret []byte
	mu     sync.Mutex
	used   map[string]time.Time // and when each may be forgotten
}

func newPuzzles() *puzzles {
	secret := make([]byte, 32)
	_, _ = rand.Read(secret) // never fails, see crypto/rand
	return &puzzles{secret: secret, used: map[string]time.Time{}}
}

func (p *puzzles) sign(b []byte) []byte {
	m := hmac.New(sha256.New, p.secret)
	m.Write(b)
	return m.Sum(nil)
}

func (p *puzzles) next(now time.Time) string {
	b := binary.BigEndian.AppendUint64(nil, uint64(now.Unix())) //nolint:gosec // G115: a date after 1970
	b = append(b, make([]byte, puzzleHead-8)...)
	_, _ = rand.Read(b[8:])
	return base64.RawURLEncoding.EncodeToString(append(b, p.sign(b)...))
}

// solved reports whether answer solves a puzzle of ours that is still fresh.
// Each puzzle counts once.
func (p *puzzles) solved(puzzle, answer string, now time.Time) bool {
	b, err := base64.RawURLEncoding.Strict().DecodeString(puzzle)
	if err != nil || len(b) != puzzleHead+sha256.Size || len(answer) > 20 || !hmac.Equal(b[puzzleHead:], p.sign(b[:puzzleHead])) {
		return false
	}
	made := time.Unix(int64(binary.BigEndian.Uint64(b)), 0) //nolint:gosec // G115: signed by us
	sum := sha256.Sum256([]byte(puzzle + "." + answer))
	if now.Sub(made) > puzzleLife || bits.LeadingZeros32(binary.BigEndian.Uint32(sum[:])) < PuzzleBits {
		return false
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	for k, until := range p.used {
		if now.After(until) {
			delete(p.used, k)
		}
	}
	if _, again := p.used[string(b)]; again {
		return false
	}
	p.used[string(b)] = made.Add(puzzleLife)
	return true
}
