# PureCast Audio

Streams **only tab/system audio** from a Chromebook to a phone over WebRTC.
The microphone is never requested: the code only calls `getDisplayMedia`, drops the video track at once,
and never calls `getUserMedia`.

Files: `server.js` (signaling + static server, one dependency: `ws`), `public/index.html` (sender and receiver UI),
`public/qrcode.js` (vendored QR generator), `.github/workflows/build-apk.yml` (cloud APK build).

## 1. Run on the Chromebook (Asus C302)

You need the Linux (Crostini) environment: Settings > About ChromeOS > Developers > Linux development environment > Turn on.

    sudo apt update && sudo apt install -y nodejs npm
    cd purecast && npm install
    npm start

Open **http://localhost:3000** in Chrome on the Chromebook (use `localhost`, not the IP: `getDisplayMedia` needs a secure context and localhost counts as one).

### Make the phone able to reach the server
Crostini sits behind its own NAT, so the phone cannot see it by default:
1. Settings > About ChromeOS > Developers > Linux development environment > **Port forwarding** > Add port **3000**, TCP.
2. Find the Chromebook's Wi-Fi IP (Settings > Network > Wi-Fi > your network), e.g. `192.168.1.20`.
3. In the sender screen, type `192.168.1.20:3000` into "Phone connects to". The QR code updates.

If that is too fiddly, run `npm start` on any other machine on your Wi-Fi, or deploy `server.js` to a free Node host with HTTPS (Render, Railway, Fly). Only SDP/ICE text goes through the server, never audio.

## 2. Use it
1. Chromebook: **Start a room** > **Start Audio Share**. Pick **Chrome Tab** and tick **Also share tab audio** (or Entire Screen + **Also share system audio**).
2. Phone: scan the QR with Android Chrome (or type the 4-character code in the APK).
3. Tap **Tap to Unmute & Play** on the phone.

If no audio track is shared the sender shows a warning and asks you to share again.

## 3. Get the APK (no Android Studio needed)
Android Studio does not run well on a C302, so GitHub builds it for you:
1. Create a GitHub repo and push this folder (the `.github` folder must be included).
2. Repo > Actions > **Build PureCast APK** > Run workflow (it also runs on every push to `main`).
3. When it finishes (about 5 minutes), open the run and download the artifact **PureCast-Audio-apk**, unzip it to get `app-debug.apk`.
4. Copy it to the phone, open it, allow "Install unknown apps" for your file manager or browser, install.
5. In the app: enter the Chromebook's `IP:3000` once (it is remembered) and the room code.

The APK is receiver-only. The sender must run in Chrome on the Chromebook.

## Browser limits
- **ChromeOS / desktop Chrome, tab audio**: reliable. Pick a tab and tick "Also share tab audio".
- **Entire-screen system audio**: depends on the ChromeOS version; works on current ChromeOS Chrome (about 105+), may not show the checkbox on old builds. Fall back to tab audio.
- Chrome's "Stop sharing" bar ends the stream; the app notices and resets.
- **Android Chrome / the APK**: receiving works. Autoplay rules force the tap-to-play button.
- **iOS Safari**: can receive WebRTC audio but is stricter: needs a tap, may mute when the screen locks, and has no tab-audio capture (irrelevant for receiving).
- Latency is typically 40-120 ms on good Wi-Fi. Use 5 GHz and keep both devices on the same network. Some Wi-Fi networks block device-to-device traffic ("client isolation"); a phone hotspot network does not.
- The receiver asks for a screen wake lock and sets a media session so audio keeps playing; some phone brands (Vivo included) still pause background tabs, so keep the screen on or exempt the app from battery optimisation.

## Optional: HTTPS on your LAN
    openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 365 -subj "/CN=purecast"
`server.js` switches to HTTPS automatically when `cert.pem` and `key.pem` exist (accept the certificate warning on each device).
