#!/bin/sh
# shot.sh <html> <png> [width] [height]  — headless Chrome screenshot of a built page
W=${3:-1100}; H=${4:-3000}
timeout 60 google-chrome --headless=new --disable-gpu --no-sandbox --hide-scrollbars --window-size=$W,$H --virtual-time-budget=3000 --screenshot="$2" "file://$1" 2>&1 | grep -v -E "^\[|dbus|Fontconfig" | tail -3
