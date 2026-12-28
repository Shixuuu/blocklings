// What a bot's computer is made of, inside: Debian with a small Xfce desktop, started when its screen is first needed, and the program
// that sees and works its screen for the bot's helper.

import { blocklingsPlugin } from "./plugin.ts";

export const IMAGE = "debian:trixie-slim";
export const HOME = "/home/bot";
export const SCREEN = { width: 1280, height: 800 } as const;
/** Pi's own daemon there: the bot's file and shell tools run through it. */
export const PI_ENV = "/opt/blocklings/pi-env";
export const DESKTOP = "/opt/blocklings/desktop";
export const ACT = "/opt/blocklings/act";
/** What a program of the bot's starts with, besides the engine's own. */
export const AT_HOME = [
	`HOME=${HOME}`,
	`PATH=${HOME}/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin`,
] as const;
/** Holds a file for each app installed there. */
export const INSTALLED = `${HOME}/.local/share/blocklings/apps`;
/** The screen's socket inside; the engine shows it on this machine. */
export const SCREEN_SOCKET = "/run/blk/vnc.sock";

/** The desktop's own look, as system defaults: what a person or the bot changes there stays theirs. */
const LOOK = `mkdir -p /opt/blocklings /etc/xdg/xfce4/xfconf/xfce-perchannel-xml
cd /etc/xdg/xfce4/xfconf/xfce-perchannel-xml
cat > xfce4-desktop.xml <<'END'
<?xml version="1.0" encoding="UTF-8"?>
<channel name="xfce4-desktop" version="1.0">
  <property name="backdrop" type="empty"><property name="screen0" type="empty"><property name="monitorVNC-0" type="empty"><property name="workspace0" type="empty">
    <property name="image-style" type="int" value="1"/>
    <property name="last-image" type="string" value="/opt/blocklings/backdrop.png"/>
  </property></property></property></property>
  <property name="desktop-icons" type="empty"><property name="style" type="int" value="2"/><property name="file-icons" type="empty"><property name="show-filesystem" type="bool" value="false"/><property name="show-removable" type="bool" value="false"/></property></property>
</channel>
END
cat > xfwm4.xml <<'END'
<?xml version="1.0" encoding="UTF-8"?>
<channel name="xfwm4" version="1.0"><property name="general" type="empty">
  <property name="workspace_count" type="int" value="1"/>
  <property name="title_font" type="string" value="Inter Semi-Bold 10"/>
</property></channel>
END
cat > /etc/xdg/xfce4/panel/default.xml <<'END'
<?xml version="1.0" encoding="UTF-8"?>
<channel name="xfce4-panel" version="1.0">
  <property name="configver" type="int" value="2"/>
  <property name="panels" type="array"><value type="int" value="1"/>
    <property name="dark-mode" type="bool" value="true"/>
    <property name="panel-1" type="empty">
      <property name="position" type="string" value="p=8;x=640;y=780"/>
      <property name="length" type="uint" value="100"/>
      <property name="position-locked" type="bool" value="true"/>
      <property name="size" type="uint" value="40"/>
      <property name="icon-size" type="uint" value="24"/>
      <property name="plugin-ids" type="array"><value type="int" value="1"/><value type="int" value="2"/><value type="int" value="3"/><value type="int" value="4"/><value type="int" value="5"/><value type="int" value="6"/><value type="int" value="7"/><value type="int" value="8"/></property>
    </property>
  </property>
  <property name="plugins" type="empty">
    <property name="plugin-1" type="string" value="applicationsmenu"><property name="show-button-title" type="bool" value="false"/></property>
    <property name="plugin-2" type="string" value="launcher"><property name="items" type="array"><value type="string" value="xfce4-web-browser.desktop"/></property></property>
    <property name="plugin-3" type="string" value="launcher"><property name="items" type="array"><value type="string" value="xfce4-file-manager.desktop"/></property></property>
    <property name="plugin-4" type="string" value="launcher"><property name="items" type="array"><value type="string" value="xfce4-terminal-emulator.desktop"/></property></property>
    <property name="plugin-5" type="string" value="tasklist"><property name="grouping" type="uint" value="1"/></property>
    <property name="plugin-6" type="string" value="separator"><property name="expand" type="bool" value="true"/><property name="style" type="uint" value="0"/></property>
    <property name="plugin-7" type="string" value="systray"><property name="square-icons" type="bool" value="true"/></property>
    <property name="plugin-8" type="string" value="clock"><property name="digital-layout" type="uint" value="3"/><property name="digital-time-format" type="string" value="%H:%M"/></property>
  </property>
</channel>
END
python3 - <<'END'
import struct, zlib
W, H, U = 1280, 800, 40
paper, line = (236, 232, 224), (228, 223, 213)
rows = [bytearray(b"".join(bytes(line if x % U == 0 or y % U == 0 else paper) for x in range(W))) for y in range(H)]
def cell(cx, cy, tone):
    lit = tuple(min(255, c + 14) for c in tone); shade = tuple(c - 18 for c in tone)
    for y in range(cy * U + 1, cy * U + U):
        for x in range(cx * U + 1, cx * U + U):
            i, j = x - cx * U, y - cy * U
            rows[y][x * 3:x * 3 + 3] = bytes(lit if j < 5 else shade if j > U - 5 else tone)
tones = [(222, 170, 148), (186, 200, 214), (226, 206, 158), (180, 206, 188), (204, 190, 222)]
stack = [(0, [(24, 18), (25, 18), (26, 18), (26, 17)]), (1, [(27, 18), (28, 18), (27, 17), (28, 17)]),
         (2, [(29, 18), (30, 18), (31, 18), (30, 17)]), (3, [(31, 17), (31, 16), (30, 16), (31, 15)]), (4, [(25, 11), (26, 11), (24, 12), (25, 12)])]
for tone, cells in stack:
    for cx, cy in cells: cell(cx, cy, tones[tone])
raw = b"".join(b"\\0" + bytes(row) for row in rows)
part = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
open("/opt/blocklings/backdrop.png", "wb").write(b"\\x89PNG\\r\\n\\x1a\\n" + part(b"IHDR", struct.pack(">2I5B", W, H, 8, 2, 0, 0, 0)) + part(b"IDAT", zlib.compress(raw)) + part(b"IEND", b""))
END`;

/** Run once as root. Safe to run again after it was cut short. */
export const SETUP = `set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends \\
  xfwm4 xfce4-panel xfdesktop4 xfce4-terminal xfce4-settings thunar xfconf dbus-x11 dbus \\
  tigervnc-standalone-server tigervnc-common chromium xdotool scrot x11-utils x11-xserver-utils xclip \\
  fonts-inter fonts-noto-color-emoji fonts-dejavu-core adwaita-icon-theme gtk2-engines-pixbuf \\
  tzdata python3 python3-venv pipx git curl ca-certificates sudo procps less nano ripgrep >/dev/null
apt-get clean
rm -rf /var/lib/apt/lists/*
id bot >/dev/null 2>&1 || useradd -m -s /bin/bash bot
echo 'bot ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/bot
mkdir -p /etc/chromium.d ${HOME}/Desktop ${HOME}/Downloads
echo 'export CHROMIUM_FLAGS="$CHROMIUM_FLAGS --no-first-run --no-default-browser-check --password-store=basic"' > /etc/chromium.d/blocklings
chown -R bot:bot ${HOME}
${LOOK}
`;

/** Starts the desktop unless it runs, its clock in the time zone given. Run as root: what lives in /run and /tmp is gone after a boot. */
export const DESKTOP_SCRIPT = `#!/bin/sh
mkdir -p /run/blk /run/user/bot /tmp/.X11-unix
chown bot:bot /run/blk /run/user/bot
chmod 700 /run/blk /run/user/bot
chmod 1777 /tmp/.X11-unix
[ -e "/usr/share/zoneinfo/$1" ] && ln -sf "/usr/share/zoneinfo/$1" /etc/localtime
pgrep -u bot Xtigervnc >/dev/null && exit 0
rm -f /tmp/.X1-lock /tmp/.X11-unix/X1 ${SCREEN_SOCKET}
cat > /run/blk/session <<'END'
#!/bin/sh
export HOME=${HOME} USER=bot DISPLAY=:1 XDG_RUNTIME_DIR=/run/user/bot LANG=C.UTF-8 XDG_CURRENT_DESKTOP=XFCE
cd "$HOME"
setsid Xtigervnc :1 -geometry ${SCREEN.width}x${SCREEN.height} -depth 24 -SecurityTypes None -rfbport -1 \\
  -rfbunixpath ${SCREEN_SOCKET} -rfbunixmode 0600 -AlwaysShared -AcceptSetDesktopSize=0 >/tmp/screen.log 2>&1 &
for i in $(seq 100); do [ -e /tmp/.X11-unix/X1 ] && break; sleep 0.05; done
setsid dbus-launch --exit-with-session sh -c 'xfsettingsd & xfwm4 & xfdesktop & exec xfce4-panel' >/tmp/desktop.log 2>&1 &
for i in $(seq 100); do [ -e ${SCREEN_SOCKET} ] && break; sleep 0.05; done
END
chmod 755 /run/blk/session
su bot -c /run/blk/session
[ -e ${SCREEN_SOCKET} ]
`;

/** One step on the screen, told as JSON on its input; what the screen shows after it, as a JPEG on its output. */
export const ACT_SCRIPT = `#!/usr/bin/env python3
import json, os, subprocess, sys, time
os.environ.update(HOME="${HOME}", DISPLAY=":1", XDG_RUNTIME_DIR="/run/user/bot", LANG="C.UTF-8")
step = json.load(sys.stdin)
do = step["do"]
def x(*args, **more):
    subprocess.run(["xdotool", *[str(a) for a in args]], check=True, **more)
def to():
    if "x" in step and "y" in step:
        x("mousemove", "--sync", step["x"], step["y"])
pause = 0.7
if do == "look":
    pause = 0
elif do == "click":
    to()
    x("click", "--repeat", step.get("times", 1), "--delay", 90, {"left": 1, "middle": 2, "right": 3}[step.get("button", "left")])
elif do == "move":
    to()
elif do == "drag":
    to()
    x("mousedown", 1)
    x("mousemove", "--sync", step["toX"], step["toY"])
    x("mouseup", 1)
elif do == "scroll":
    to()
    turns = step.get("turns", 3)
    x("click", "--repeat", abs(turns), "--delay", 20, 5 if turns > 0 else 4)
elif do == "type":
    x("type", "--clearmodifiers", "--delay", 12, "--file", "-", input=step["text"].encode())
elif do == "key":
    x("key", "--clearmodifiers", step["keys"])
elif do == "open":
    subprocess.Popen(["chromium", step["url"]], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True, cwd="${HOME}")
    pause = 4
elif do == "wait":
    pause = min(step.get("seconds", 2), 30)
time.sleep(pause)
shot = "/run/user/bot/screen.jpg"
subprocess.run(["scrot", "--overwrite", "--pointer", "--quality", "80", shot], check=True)
with open(shot, "rb") as file:
    sys.stdout.buffer.write(file.read())
`;

/** The file namespace of a computer's environments: the same on the server and the workers. */
export function filesOf(machine: string): string {
	return `${blocklingsPlugin.id("computer")}:${machine}`;
}
