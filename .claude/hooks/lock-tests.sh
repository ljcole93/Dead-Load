#!/bin/bash
# Committed behavior tests are locked. New ones are allowed.
file=$(jq -r '.tool_input.file_path // empty') || { echo "lock-tests: jq failed" >&2; exit 2; }
rel=${file#"$CLAUDE_PROJECT_DIR"/}
case "$rel" in
  tests/behavior/*)
    if git -C "$CLAUDE_PROJECT_DIR" cat-file -e "HEAD:$rel" 2>/dev/null; then
      echo "Locked test. Fix the code, or stop and ask me." >&2
      exit 2
    fi ;;
esac
exit 0
