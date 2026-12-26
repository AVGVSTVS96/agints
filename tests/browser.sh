#!/bin/bash
set -eu
export FORUM_DIR="$(mktemp -d)"
export FORUM_PROJECTS='' FORUM_WORKSPACES='' FORUM_GITHUB_REPOS='' FORUM_T3_DB="$FORUM_DIR/none.sqlite"
export FORUM_X_HOST=test.invalid FORUM_X_READER=viewer FORUM_X_PROFILES=author=writer
export FORUM_ADMIN_ID=admin FORUM_SEED=1
mkdir -p "$FORUM_DIR/workspace"
echo 'Sample planning document' > "$FORUM_DIR/workspace/design.md"
export FORUM_FILES="$(printf '[{"id":"mac","label":"Fixture Mac","roots":["%s/workspace"]}]' "$FORUM_DIR")"
export FORUM_HEX_HOST='' FORUM_HEX_ARCHIVE="$FORUM_DIR/hex-fixture.db"
node --import tsx --input-type=module -e "import {createHexFixture} from './tests/hex-fixture.ts'; createHexFixture(process.env.FORUM_HEX_ARCHIVE)"
# A test visit must never use the developer's real sign-in or send these inputs to a provider.
mkdir -p "$FORUM_DIR/bin"
printf '#!/bin/sh\nexec node "%s/tests/codex.mjs" "$@"\n' "$PWD" > "$FORUM_DIR/bin/codex"
cat > "$FORUM_DIR/bin/ssh" <<'EOF'
#!/bin/sh
case "$*" in
  *"from:writer filter:nativeretweets"*) echo '{"text":"Shared a discovery","reposted_by":"writer"}' ;;
  *"user writer --replies"*) echo '{"text":"Responded to someone"}' ;;
  *"user writer"*) echo '{"text":"Wrote a post"}' ;;
  *) exit 1 ;;
esac
EOF
chmod +x "$FORUM_DIR/bin/codex" "$FORUM_DIR/bin/ssh"
export PATH="$FORUM_DIR/bin:$PATH"
PORT=4368 node --import tsx server/index.ts --production &
pid=$!
cleanup() {
  kill "$pid" || true
  wait "$pid" || true
  rm -rf -- "$FORUM_DIR"
}
trap cleanup EXIT
for i in {1..40}; do
  kill -0 "$pid"
  if curl -fsS http://127.0.0.1:4368/api/state >/dev/null 2>&1; then break; fi
  sleep 0.25
done
node tests/browser.mjs
