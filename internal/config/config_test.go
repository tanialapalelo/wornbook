package config

import "testing"

func TestOpenSignupNeedsItsSettings(t *testing.T) {
	all := map[string]string{
		"DATABASE_URL": "postgres://x", "SIGNUP_OPEN": "true", "BREVO_API_KEY": "x", "MAIL_FROM": "halo@example.com",
		"PUBLIC_URL": "https://wornbook.example.com", "CONTACT_EMAIL": "halo@example.com", "TRUSTED_EMAILS": "", "GEMINI_API_KEY": "", "ANTHROPIC_API_KEY": "", "SIGNUP_CODE": "",
	}
	set := func(change map[string]string) (Config, error) {
		for k, v := range all {
			t.Setenv(k, v)
		}
		for k, v := range change {
			t.Setenv(k, v)
		}
		return FromEnv()
	}
	c, err := set(nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Trusted) != 0 {
		t.Errorf("trusted without being asked: %v", c.Trusted)
	}
	if c, _ = set(map[string]string{"TRUSTED_EMAILS": " A@example.com, b@example.com"}); !c.Trusted["a@example.com"] || len(c.Trusted) != 2 {
		t.Errorf("list: %v", c.Trusted)
	}
	// Closing sign-up later must not hand the AI features to everyone who joined.
	if _, err = set(map[string]string{"SIGNUP_OPEN": "", "GEMINI_API_KEY": "x"}); err == nil {
		t.Error("started with an AI key and nobody who may use it")
	}
	for _, wrong := range []map[string]string{
		{"BREVO_API_KEY": ""}, {"MAIL_FROM": ""}, {"CONTACT_EMAIL": ""}, {"SIGNUP_CODE": "kode-yang-panjang"}, {"PUBLIC_URL": ""},
		{"PUBLIC_URL": "http://wornbook.example.com"}, {"PUBLIC_URL": "https://wornbook.example.com/app"},
	} {
		if _, err := set(wrong); err == nil {
			t.Errorf("started with %v", wrong)
		}
	}
}
