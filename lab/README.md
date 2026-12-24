# Device lab

A separate page for trying Phase 1 on real devices. It does not touch the UsFlix app. The findings are in [RESULTS.md](RESULTS.md).

## Test a phone

Build once, then start it with an H.264/AAC movie you are allowed to use:

```powershell
npm run lab:build
npm run lab -- "D:\Movies\test.mp4" --public
```

`--public` opens your own ngrok address, which phones need for storage and the microphone. The movie itself never goes through ngrok. Open the printed link on the phone and follow the seven steps. The last one sends the result to `data/lab/results` on the PC. Press Ctrl+C to close the address.

Repeat with the phone on:

1. the same Wi-Fi
2. mobile data
3. another home's Wi-Fi

In the call step, also try a Bluetooth headset, refusing the microphone and locking the phone.

## Check the code

```powershell
npm run lab:check
npm run lab:browser
```

The browser tests need the sample movies in `data/lab/fixtures`, which Git ignores. Close other heavy programs first, because the tests have time limits. In Git Bash, `. helper/env.sh` prepares Go for `go test ./...` in `helper`. `node lab/package/make.ts` builds and tries the setup prototype.
