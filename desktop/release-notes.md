## Downloads

- **macOS** (Apple Silicon, macOS 12 or later): `Open-Chessame-mac-arm64.dmg`
- **Windows** (64-bit): `Open-Chessame-windows-x64-setup.exe`
- **Linux** (64-bit): `Open-Chessame-linux-x86_64.AppImage`, or `open-chessame_amd64.deb` for Debian and Ubuntu

## The first time you open it

These builds aren't signed yet, so each system warns you once.

**macOS.** The quickest way is to paste this into Terminal:

```bash
curl -fsSL https://github.com/mentaldesk/open-chessame/releases/latest/download/install.sh | bash
```

It downloads the app into Applications and opens it. macOS doesn't stop apps that curl downloads. The script is `install.sh` below, if you want to read it first.

If you download the dmg in a browser instead:

1. Open the dmg and drag Open Chessame into Applications.
2. Open Open Chessame. macOS says it can't verify the app. Click **Done**.
3. Open **System Settings → Privacy & Security**, scroll down to the message about Open Chessame, and click **Open Anyway**.

**Windows.** SmartScreen says "Windows protected your PC". Click **More info**, then **Run anyway**.

**Linux.** On Debian and Ubuntu, install the deb with `sudo apt install ./open-chessame_amd64.deb`. Elsewhere, make the AppImage executable with `chmod +x Open-Chessame-linux-x86_64.AppImage` and run it. The AppImage needs FUSE 2, which on Ubuntu is `sudo apt install libfuse2` (`libfuse2t64` on 24.04 and later).

## What's included

Open Chessame's code is licensed under the [AGPL-3.0](https://github.com/mentaldesk/open-chessame/blob/main/LICENSE), and its course and artwork under [their own terms](https://github.com/mentaldesk/open-chessame/blob/main/LICENSE-COURSE-AND-ARTWORK.md). It ships with Stockfish, licensed under the GPL-3.0, and Maia-3, licensed under the AGPL-3.0, whose source code is attached as `*-source.tar.gz`. `THIRD-PARTY-NOTICES.md` lists everything the app includes and its licence.
