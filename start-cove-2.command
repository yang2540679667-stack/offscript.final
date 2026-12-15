#!/bin/zsh
cd "$(dirname "$0")"
if ! /usr/bin/curl -fsS --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  /usr/bin/nohup /usr/bin/env OLLAMA_ORIGINS='*' /usr/local/bin/ollama serve >/private/tmp/cove2-ollama.log 2>&1 &
  for n in {1..20}; do
    /usr/bin/curl -fsS --max-time 1 http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break
    sleep 1
  done
fi
/usr/bin/open "cove-2.html"
