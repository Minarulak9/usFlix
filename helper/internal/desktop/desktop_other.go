//go:build !windows

package desktop

func Pick(string) (string, error) { return "", ErrUnsupported }

func Seal([]byte) ([]byte, error) { return nil, ErrUnsupported }

func Unseal([]byte) ([]byte, error) { return nil, ErrUnsupported }
