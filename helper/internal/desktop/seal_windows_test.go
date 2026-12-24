package desktop

import (
	"bytes"
	"encoding/base64"
	"strings"
	"testing"
)

func run(command string, in []byte) (code int, out, errs string) {
	var o, e bytes.Buffer
	code = Run([]string{command}, bytes.NewReader(in), &o, &e)
	return code, o.String(), e.String()
}

func TestSealRoundTrip(t *testing.T) {
	for name, secret := range map[string][]byte{
		"empty":   {},
		"text":    []byte("test_only_secret"),
		"unicode": []byte("ключ 鍵\n"),
		"binary":  {0, 255, 10, 13, 0},
		"largest": bytes.Repeat([]byte("x"), MaxSecret),
	} {
		t.Run(name, func(t *testing.T) {
			code, sealed, errs := run("seal", secret)
			if code != 0 || errs != "" || sealed == "" {
				t.Fatalf("seal: %d %q", code, errs)
			}
			if len(secret) > 5 && strings.Contains(sealed, base64.StdEncoding.EncodeToString(secret)) {
				t.Fatal("the secret is readable")
			}
			// Files often gain a line break.
			code, opened, errs := run("unseal", []byte(sealed+"\r\n"))
			if code != 0 || errs != "" || opened != string(secret) {
				t.Fatalf("unseal: %d %q", code, errs)
			}
		})
	}
}

func TestSealRefuses(t *testing.T) {
	_, sealed, _ := run("seal", []byte("test_only_secret"))
	raw, err := base64.StdEncoding.DecodeString(sealed)
	if err != nil {
		t.Fatal(err)
	}
	raw[len(raw)/2] ^= 1
	tampered := base64.StdEncoding.EncodeToString(raw)
	for _, c := range []struct{ name, command, in, code string }{
		{"oversize secret", "seal", strings.Repeat("x", MaxSecret+1), "oversize"},
		{"oversize sealed", "unseal", strings.Repeat("A", maxSealed+1), "oversize"},
		{"tampered", "unseal", tampered, "invalid"},
		{"cut short", "unseal", sealed[:len(sealed)/8*4], "invalid"},
		{"not base64", "unseal", "test_only_secret", "invalid"},
		{"nothing", "unseal", "", "invalid"},
		{"unknown command", "open", "", "invalid"},
	} {
		t.Run(c.name, func(t *testing.T) {
			code, out, errs := run(c.command, []byte(c.in))
			if code != 1 || out != "" || errs != c.code+"\n" {
				t.Fatalf("%d %q %q", code, out, errs)
			}
		})
	}
}

// Another program of the same user that calls DPAPI without the app's own value gets nothing.
func TestSealIsBoundToTheApp(t *testing.T) {
	sealed, err := Seal([]byte("test_only_secret"))
	if err != nil {
		t.Fatal(err)
	}
	own := entropy
	defer func() { entropy = own }()
	entropy = []byte("other")
	if _, err := Unseal(sealed); err != ErrInvalid {
		t.Fatal("opened without the right entropy")
	}
}
