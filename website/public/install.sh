#!/usr/bin/env bash
set -euo pipefail

REPO="toolsmith-dev/helix"
MODE="server"
HOST="0.0.0.0"
PORT="7878"
INSTALL_SERVICE=1
AUTO_UPDATE=1
SYSTEM_SERVICE=0
TMP_DIR=""

cleanup() {
  if [ -n "${TMP_DIR:-}" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

usage() {
  cat <<'EOF'
Helix Installer (macOS & Linux)

Usage:
  curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash
  curl -fsSL https://toolsmith-dev.github.io/helix/install.sh | bash -s -- [OPTIONS]

Options:
  --server         Install standalone headless helix-server (default)
  --desktop        Install the Helix Desktop app (.dmg / .deb / .rpm / .AppImage)
  --host <ADDR>    Server bind address (default: 0.0.0.0)
  --port <PORT>    Server HTTP/WS port (default: 7878)
  --auto-update    Enable idle-only automatic updates for helix-server (default)
  --no-auto-update Disable automatic updates for helix-server
  --no-service     Do not install/start the autostart background service
  --system         (Linux) Install systemd service system-wide (uses sudo)
  -h, --help       Show this help
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --server) MODE="server"; shift ;;
    --desktop) MODE="desktop"; shift ;;
    --host) HOST="${2:?--host requires a value}"; shift 2 ;;
    --port) PORT="${2:?--port requires a value}"; shift 2 ;;
    --auto-update) AUTO_UPDATE=1; shift ;;
    --no-auto-update) AUTO_UPDATE=0; shift ;;
    --no-service) INSTALL_SERVICE=0; shift ;;
    --system) SYSTEM_SERVICE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Linux)
    case "$ARCH" in
      x86_64|amd64) PLATFORM="linux-x64" ;;
      *) echo "Unsupported Linux architecture: $ARCH" >&2; exit 1 ;;
    esac
    ;;
  Darwin)
    case "$ARCH" in
      arm64|aarch64) PLATFORM="macos-arm64" ;;
      x86_64) PLATFORM="macos-x64" ;;
      *) echo "Unsupported macOS architecture: $ARCH" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "Unsupported OS: $OS (on Windows, use install.ps1)" >&2
    exit 1
    ;;
esac

if ! command -v curl >/dev/null 2>&1; then
  echo "Error: curl is required." >&2
  exit 1
fi

install_server() {
  local archive_url="https://github.com/${REPO}/releases/latest/download/helix-server-${PLATFORM}.tar.gz"
  local install_root="${XDG_DATA_HOME:-$HOME/.local/share}/helix-server/app"
  local bin_dir="$HOME/.local/bin"
  TMP_DIR="$(mktemp -d)"

  echo "==> Downloading helix-server (${PLATFORM})..."
  curl -fL --progress-bar "$archive_url" -o "$TMP_DIR/helix-server.tar.gz"

  echo "==> Extracting to ${install_root}..."
  tar -xzf "$TMP_DIR/helix-server.tar.gz" -C "$TMP_DIR"

  local extracted_dir
  extracted_dir="$(find "$TMP_DIR" -maxdepth 2 -type f -name 'helix-server' -exec dirname {} \; | head -n 1)"
  if [ -z "$extracted_dir" ]; then
    echo "Error: could not find helix-server binary inside downloaded archive." >&2
    exit 1
  fi

  mkdir -p "$install_root" "$bin_dir"
  cp -f "$extracted_dir/helix-server" "$install_root/helix-server"
  chmod +x "$install_root/helix-server"
  if [ -d "$extracted_dir/dist" ]; then
    rm -rf "$install_root/dist"
    cp -r "$extracted_dir/dist" "$install_root/dist"
  fi
  ln -sf "$install_root/helix-server" "$bin_dir/helix-server"

  echo "==> Installed: $install_root/helix-server"
  if ! echo ":$PATH:" | grep -q ":$bin_dir:"; then
    echo "    Note: add $bin_dir to your PATH to run 'helix-server' directly."
  fi

  if [ "$INSTALL_SERVICE" -eq 1 ]; then
    local svc_args=(service install --host "$HOST" --port "$PORT")
    if [ "$AUTO_UPDATE" -eq 1 ]; then
      svc_args+=(--auto-update)
    fi
    if [ "$SYSTEM_SERVICE" -eq 1 ]; then
      svc_args+=(--system)
      echo "==> Installing system-wide autostart service (sudo)..."
      sudo "$install_root/helix-server" "${svc_args[@]}"
    else
      echo "==> Installing autostart background service..."
      "$install_root/helix-server" "${svc_args[@]}"
    fi
    echo ""
    echo "Helix Server is running and will automatically start on reboot!"

    # Wait briefly for helix-server to bind and write runtime.json, then print pairing info
    local ready=0
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16; do
      if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
        ready=1
        break
      fi
      sleep 0.5
    done

    echo ""
    if [ "$ready" -eq 1 ] && "$install_root/helix-server" pair 2>/dev/null; then
      echo ""
      echo "Useful commands:"
      echo "  Pair another device anytime: $bin_dir/helix-server pair"
      echo "  View service status/logs:    $bin_dir/helix-server service status | logs"
      echo "  Update manually:             $bin_dir/helix-server update  (or Settings -> About)"
    else
      echo "View your pairing code & QR code with:"
      echo "  $bin_dir/helix-server pair"
      echo "  $bin_dir/helix-server service logs"
    fi
  else
    echo ""
    echo "Run manually with:"
    echo "  $bin_dir/helix-server --host ${HOST} --port ${PORT}"
  fi
}

install_desktop() {
  local api_url="https://api.github.com/repos/${REPO}/releases/latest"
  local release_json
  echo "==> Checking latest Helix Desktop release..."
  release_json="$(curl -fsSL -H 'Accept: application/vnd.github+json' "$api_url")"

  TMP_DIR="$(mktemp -d)"

  if [ "$OS" = "Darwin" ]; then
    local dmg_suffix="x64.dmg"
    if [ "$PLATFORM" = "macos-arm64" ]; then
      dmg_suffix="aarch64.dmg"
    fi
    local download_url
    download_url="$(printf '%s' "$release_json" | grep -oE "https://[^\"]+_${dmg_suffix}" | head -n 1)"
    if [ -z "$download_url" ]; then
      echo "Error: could not find macOS .dmg (${dmg_suffix}) in latest release." >&2
      exit 1
    fi
    echo "==> Downloading ${download_url}..."
    curl -fL --progress-bar "$download_url" -o "$TMP_DIR/Helix.dmg"
    local mount_point="$TMP_DIR/mnt"
    mkdir -p "$mount_point"
    hdiutil attach "$TMP_DIR/Helix.dmg" -mountpoint "$mount_point" -nobrowse -quiet
    local app_dest="/Applications/Helix.app"
    if [ ! -w "/Applications" ]; then
      mkdir -p "$HOME/Applications"
      app_dest="$HOME/Applications/Helix.app"
    fi
    echo "==> Installing to ${app_dest}..."
    rm -rf "$app_dest"
    cp -R "$mount_point/Helix.app" "$app_dest"
    hdiutil detach "$mount_point" -quiet || true
    echo "==> Installed Helix Desktop to ${app_dest}"
    open "$app_dest" || true
  else
    # Linux: prefer .deb on Debian/Ubuntu, .rpm on Fedora/RHEL, else .AppImage
    if command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
      local deb_url
      deb_url="$(printf '%s' "$release_json" | grep -oE 'https://[^"]+_amd64\.deb' | head -n 1)"
      if [ -n "$deb_url" ]; then
        echo "==> Downloading ${deb_url}..."
        curl -fL --progress-bar "$deb_url" -o "$TMP_DIR/helix.deb"
        echo "==> Installing .deb package (sudo)..."
        sudo apt-get install -y "$TMP_DIR/helix.deb"
        echo "==> Helix Desktop installed!"
        return
      fi
    elif command -v dnf >/dev/null 2>&1 || command -v rpm >/dev/null 2>&1; then
      local rpm_url
      rpm_url="$(printf '%s' "$release_json" | grep -oE 'https://[^"]+\.x86_64\.rpm' | head -n 1)"
      if [ -n "$rpm_url" ]; then
        echo "==> Downloading ${rpm_url}..."
        curl -fL --progress-bar "$rpm_url" -o "$TMP_DIR/helix.rpm"
        if command -v dnf >/dev/null 2>&1; then
          sudo dnf install -y "$TMP_DIR/helix.rpm"
        else
          sudo rpm -Uvh "$TMP_DIR/helix.rpm"
        fi
        echo "==> Helix Desktop installed!"
        return
      fi
    fi

    local appimage_url
    appimage_url="$(printf '%s' "$release_json" | grep -oE 'https://[^"]+_amd64\.AppImage' | head -n 1)"
    if [ -z "$appimage_url" ]; then
      echo "Error: could not find Linux installer in latest release." >&2
      exit 1
    fi
    mkdir -p "$HOME/.local/bin"
    echo "==> Downloading ${appimage_url}..."
    curl -fL --progress-bar "$appimage_url" -o "$HOME/.local/bin/helix"
    chmod +x "$HOME/.local/bin/helix"
    echo "==> Installed Helix AppImage to $HOME/.local/bin/helix"
  fi
}

if [ "$MODE" = "desktop" ]; then
  install_desktop
else
  install_server
fi
