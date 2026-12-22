#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# package-macos.sh: build, sign, package and notarise the ECHOLALIA plugins for macOS.
#
# Produces one installer, plugin/dist/Echolalia_<version>.pkg, holding all three (each one an
# installer choice, all ticked by default):
#   Echolalia.component   AU     /Library/Audio/Plug-Ins/Components
#   Echolalia.vst3        VST3   /Library/Audio/Plug-Ins/VST3
#   Echolalia.clap        CLAP   /Library/Audio/Plug-Ins/CLAP
#
# Used by .github/workflows/release.yml, and runnable on a Mac by hand. Needs Xcode, CMake, Node,
# and JUCE 8.0.12 at plugin/JUCE.
#
# Environment:
#   ECHO_VERSION            version for the pkg name (default: the one in package.json)
#   ECHO_APP_IDENTITY       "Developer ID Application: ..." (default: first in the keychain)
#   ECHO_INSTALLER_IDENTITY "Developer ID Installer: ..." (default: first in the keychain)
#   Notarisation, one of:
#     ECHO_NOTARY_PROFILE   a `xcrun notarytool store-credentials` profile name
#     ECHO_NOTARY_KEY_PATH + ECHO_NOTARY_KEY_ID + ECHO_NOTARY_ISSUER
#                           App Store Connect API key (.p8)
#     ECHO_NOTARY_APPLE_ID + ECHO_NOTARY_PASSWORD + ECHO_NOTARY_TEAM_ID
#                           Apple ID + app-specific password
#
# Flags:
#   --skip-build     package what is already in plugin/build_release/
#   --no-notarize    sign + package only (local smoke test)
#
# Local example (the profile that Grid Theory uses works here too):
#   ECHO_NOTARY_PROFILE=GRIDTHEORY_NOTARY tools/package-macos.sh
# -----------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

SKIP_BUILD=0
NOTARIZE=1
for arg in "$@"; do
    case "$arg" in
        --skip-build)  SKIP_BUILD=1 ;;
        --no-notarize) NOTARIZE=0 ;;
        *) echo "unknown flag: $arg" >&2; exit 2 ;;
    esac
done

log() { printf '\n[package-macos] %s\n' "$*"; }
die() { printf '\n[package-macos] ERROR: %s\n' "$*" >&2; exit 1; }

[[ "$(uname)" == "Darwin" ]] || die "macOS only"

OWN_VERSION="$(sed -nE 's/^  "version": "([0-9.]+)".*/\1/p' package.json)"
[[ -n "$OWN_VERSION" ]] || die "could not read the version from package.json"
VERSION="${ECHO_VERSION:-$OWN_VERSION}"
# Receipts want a plain dotted version; the pkg file name keeps any suffix.
RECEIPT_VERSION="$OWN_VERSION"

BUILD_DIR="$REPO_ROOT/plugin/build_release"
STAGE="$BUILD_DIR/pkgstage"
DIST="$REPO_ROOT/plugin/dist"
PKG_NAME="Echolalia_${VERSION}.pkg"

# ---------- identities -------------------------------------------------------
find_identity() { # $1 = policy, $2 = label prefix
    security find-identity -v -p "$1" 2>/dev/null \
        | sed -nE "s/^ *[0-9]+\) [0-9A-F]+ \"($2[^\"]*)\"$/\1/p" | head -n 1
}
APP_ID="${ECHO_APP_IDENTITY:-$(find_identity codesigning 'Developer ID Application')}"
INST_ID="${ECHO_INSTALLER_IDENTITY:-$(find_identity basic 'Developer ID Installer')}"
[[ -n "$APP_ID"  ]] || die "no 'Developer ID Application' identity in the keychain"
[[ -n "$INST_ID" ]] || die "no 'Developer ID Installer' identity in the keychain"
log "Version:   $VERSION"
log "Signing:   $APP_ID"
log "Installer: $INST_ID"

# ---------- notary credentials (checked now, before a long build) ------------
if [[ $NOTARIZE -eq 1 ]]; then
    if [[ -n "${ECHO_NOTARY_PROFILE:-}" ]]; then
        AUTH=(--keychain-profile "$ECHO_NOTARY_PROFILE")
    elif [[ -n "${ECHO_NOTARY_KEY_PATH:-}" ]]; then
        AUTH=(--key "$ECHO_NOTARY_KEY_PATH" --key-id "${ECHO_NOTARY_KEY_ID:?}" --issuer "${ECHO_NOTARY_ISSUER:?}")
    elif [[ -n "${ECHO_NOTARY_APPLE_ID:-}" ]]; then
        AUTH=(--apple-id "$ECHO_NOTARY_APPLE_ID" --password "${ECHO_NOTARY_PASSWORD:?}" --team-id "${ECHO_NOTARY_TEAM_ID:?}")
    else
        die "no notary credentials (see the header of this script), or pass --no-notarize"
    fi
    log "Checking notary credentials"
    # `history` exits 0 even on an HTTP error, so look at what it printed.
    NOTARY_CHECK="$(xcrun notarytool history "${AUTH[@]}" 2>&1 || true)"
    if grep -qiE '^error|status code' <<<"$NOTARY_CHECK"; then
        printf '%s\n' "$NOTARY_CHECK" >&2
        die "notary credentials rejected (a 403 'agreement' error means: sign the latest agreement at developer.apple.com/account)"
    fi
fi

# ---------- build ------------------------------------------------------------
if [[ $SKIP_BUILD -eq 0 ]]; then
    [[ -e plugin/JUCE ]] || die "JUCE not found at plugin/JUCE (clone or symlink it first)"
    log "Build the interface"
    npm ci
    npm run build
    log "Configure (Xcode, universal)"
    # No copy into ~/Library/Audio/Plug-Ins: a dev copy there would shadow
    # the installed plugins.
    cmake -S plugin -B "$BUILD_DIR" -G Xcode -DECHOLALIA_COPY_PLUGIN_AFTER_BUILD=OFF
    log "Build (Release)"
    cmake --build "$BUILD_DIR" --config Release \
        --target Echolalia_AU Echolalia_VST3 Echolalia_CLAP -- -quiet
fi

ART="$BUILD_DIR/Echolalia_artefacts/Release"
AU="$ART/AU/Echolalia.component"
VST3="$ART/VST3/Echolalia.vst3"
CLAP="$ART/CLAP/Echolalia.clap"
for b in "$AU" "$VST3" "$CLAP"; do
    [[ -d "$b" ]] || die "missing build product: $b"
done

# ---------- sign the bundles -------------------------------------------------
ENT="$REPO_ROOT/plugin/Resources/Echolalia.entitlements"
sign_bundle() {
    log "codesign $(basename "$1")"
    /usr/bin/codesign --force --options runtime --timestamp \
        --entitlements "$ENT" --sign "$APP_ID" "$1"
    /usr/bin/codesign --verify --strict --verbose=2 "$1"
}
for b in "$AU" "$VST3" "$CLAP"; do sign_bundle "$b"; done

for b in "$AU" "$VST3" "$CLAP"; do
    lipo -info "$(find "$b/Contents/MacOS" -type f | head -n 1)"
done

# ---------- component packages ----------------------------------------------
rm -rf "$STAGE"
mkdir -p "$STAGE/pkgs" "$DIST"

# $1 bundle, $2 pkg identifier, $3 install dir, $4 output pkg, $5 scripts dir (optional)
component_pkg() {
    local bundle="$1" ident="$2" dest="$3" out="$4" scripts="${5:-}"
    local root="$STAGE/root-$ident" plist="$STAGE/$ident.plist"
    mkdir -p "$root"
    # Leave quarantine and other extended attributes behind. (macOS re-adds
    # com.apple.provenance on its own; Installer restores that as an xattr.)
    ditto --norsrc --noextattr --noqtn "$bundle" "$root/$(basename "$bundle")"
    # Not relocatable: otherwise Installer "upgrades" a copy it finds
    # elsewhere on disk (a dev build in ~/Library, say) instead of
    # installing into /Library.
    pkgbuild --analyze --root "$root" "$plist" >/dev/null
    local i=0
    while /usr/libexec/PlistBuddy -c "Print :$i" "$plist" >/dev/null 2>&1; do
        # replace = add or overwrite: newer pkgbuild omits the key entirely
        /usr/bin/plutil -replace "$i.BundleIsRelocatable" -bool NO "$plist"
        i=$((i + 1))
    done
    local args=(--root "$root" --component-plist "$plist" --identifier "$ident"
                --version "$RECEIPT_VERSION" --install-location "$dest")
    [[ -n "$scripts" ]] && args+=(--scripts "$scripts")
    log "pkgbuild $(basename "$out")"
    pkgbuild "${args[@]}" "$STAGE/pkgs/$out"
}

SCRIPTS="$STAGE/scripts-au"
mkdir -p "$SCRIPTS"
cp "$REPO_ROOT/plugin/Resources/pkg-scripts/postinstall" "$SCRIPTS/postinstall"
chmod +x "$SCRIPTS/postinstall"

component_pkg "$AU"   com.amfas.echolalia.au   /Library/Audio/Plug-Ins/Components Echolalia_AU.pkg "$SCRIPTS"
component_pkg "$VST3" com.amfas.echolalia.vst3 /Library/Audio/Plug-Ins/VST3       Echolalia_VST3.pkg
component_pkg "$CLAP" com.amfas.echolalia.clap /Library/Audio/Plug-Ins/CLAP       Echolalia_CLAP.pkg

# ---------- product archive --------------------------------------------------
RES="$STAGE/resources"
mkdir -p "$RES"
cp "$REPO_ROOT/plugin/Resources/pkg/welcome.txt" "$RES/"
sed "s/@VERSION@/$VERSION/g" "$REPO_ROOT/plugin/Resources/pkg/Distribution.xml" > "$STAGE/Distribution.xml"

OUT="$DIST/$PKG_NAME"
rm -f "$OUT"
log "productbuild $PKG_NAME"
productbuild --distribution "$STAGE/Distribution.xml" \
    --resources "$RES" --package-path "$STAGE/pkgs" \
    --sign "$INST_ID" --timestamp "$OUT"
pkgutil --check-signature "$OUT"

# ---------- notarise ---------------------------------------------------------
if [[ $NOTARIZE -eq 1 ]]; then
    log "notarytool submit (waits for Apple, usually a few minutes)"
    RESULT="$STAGE/notary.json"
    set +e
    xcrun notarytool submit "$OUT" "${AUTH[@]}" --wait --timeout 1h \
        --output-format json > "$RESULT"
    set -e
    cat "$RESULT"; echo
    STATUS="$(/usr/bin/plutil -extract status raw -o - "$RESULT" 2>/dev/null || echo unknown)"
    SUB_ID="$(/usr/bin/plutil -extract id raw -o - "$RESULT" 2>/dev/null || echo)"
    if [[ "$STATUS" != "Accepted" ]]; then
        [[ -n "$SUB_ID" ]] && xcrun notarytool log "$SUB_ID" "${AUTH[@]}" || true
        die "notarisation status: $STATUS"
    fi

    log "staple"
    xcrun stapler staple "$OUT"
    xcrun stapler validate "$OUT"
    spctl --assess --type install --verbose=2 "$OUT"
fi

( cd "$DIST" && shasum -a 256 "$PKG_NAME" > "$PKG_NAME.sha256" )
log "Done: $OUT"
