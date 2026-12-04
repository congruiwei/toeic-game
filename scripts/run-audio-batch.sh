#!/bin/bash
# Record one incremental batch end to end on the authoring Mac:
#   Kokoro synthesis -> Whisper check -> one slower re-take for differences -> sync -> validate.
# Usage (from the repository root):
#   caffeinate -dimsu bash scripts/run-audio-batch.sh docs/audio-pending-2026-12.txt
# The token list holds one language:bank:key per line. Progress goes to
# ${TOEIC_TTS_DIR}/batch-status.txt; full output to ${TOEIC_TTS_DIR}/logs/batch-<name>.log.
# Nothing is committed or pushed; review the result first.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "${ROOT}" || exit 1
LIST="${1:?token list, one language:bank:key per line}"
WORK="${TOEIC_TTS_DIR:-${HOME}/.local/share/toeic-kokoro}"
PY="${WORK}/venv/bin/python"
THREADS="${THREADS:-4}"
NAME="$(basename "${LIST}" .txt)"
LOG="${WORK}/logs/batch-${NAME}.log"
STATUS="${WORK}/batch-status.txt"
TOKENS="${WORK}/tmp/batch-${NAME}-tokens.json"
export PATH="/usr/local/bin:/opt/homebrew/bin:${HOME}/.homebrew/bin:${PATH}"
mkdir -p "${WORK}/logs" "${WORK}/tmp"
say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "${STATUS}"; }
fail() { say "FAILED: $*"; say "详细信息在 ${LOG}"; exit 1; }
run() { local label="$1"; shift; say "$label"; "$@" >> "${LOG}" 2>&1 || fail "$label"; }

[ -x "${PY}" ] || { echo "找不到录音环境 ${PY}"; exit 1; }
command -v node >/dev/null || { echo "找不到 node"; exit 1; }
# A batch interrupted part-way leaves only audio and its indexes changed: resume it.
CHANGED="$(git status --porcelain)"
if [ -z "${CHANGED}" ]; then
  : > "${STATUS}"; say "START ${NAME} (threads ${THREADS})"
elif ! printf '%s\n' "${CHANGED}" | grep -qvE '^.. "?(audio/|data/audio/)'; then
  say "RESUME ${NAME}：接着上次没录完的部分 (threads ${THREADS})"
else
  git status --short | head -20 | tee -a "${STATUS}"; fail "仓库里有录音以外的改动，先处理再录"
fi

# Earlier writer records describe finished runs. Refuse only if one of those
# scripts is really still running; otherwise archive the stale record.
for f in bank-processes.json; do
  if [ -f "${WORK}/$f" ]; then
    for pid in $(node -e 'const p=require(process.argv[1]).processes||{};console.log(Object.values(p).map(x=>x.pid).filter(Boolean).join(" "))' "${WORK}/$f"); do
      if ps -p "$pid" -o command= 2>/dev/null | grep -q 'bank-audio\|retry-bank\|correct-bank'; then fail "录音进程 $pid 还在运行"; fi
    done
    mv "${WORK}/$f" "${WORK}/$f.before-${NAME}"
  fi
done

node -e 'const fs=require("fs");const t=fs.readFileSync(process.argv[1],"utf8").split("\n").map(s=>s.trim()).filter(Boolean);
  if(new Set(t).size!==t.length)throw Error("duplicate tokens");fs.writeFileSync(process.argv[2],JSON.stringify(t));console.log(t.length+" tokens")' "${LIST}" "${TOKENS}" >> "${LOG}" 2>&1 || fail "读取清单"
say "清单 $(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).length)' "${TOKENS}") 条"

run "检查来源清单" node scripts/build-audio-source.mjs --output "${WORK}/tmp/batch-source-check.json"
cmp -s "${WORK}/tmp/batch-source-check.json" data/audio/source.json || fail "data/audio/source.json 与题库不一致"

# A long-lived generator process slows down as it runs, so record in chunks,
# each in a fresh process. Finished clips are reused instantly on the next pass.
node -e 'const fs=require("fs");const t=JSON.parse(fs.readFileSync(process.argv[1]));const n=Number(process.argv[3]);
  for(let i=0;i*n<t.length;i++)fs.writeFileSync(`${process.argv[2]}-${String(i).padStart(3,"0")}.json`,JSON.stringify(t.slice(i*n,i*n+n)));' "${TOKENS}" "${TOKENS}.part" "${CHUNK:-100}" || fail "分组"
PARTS=("${TOKENS}".part-*.json)
for i in "${!PARTS[@]}"; do
  run "1/5 生成录音（Kokoro）第 $((i+1)) / ${#PARTS[@]} 组" "${PY}" scripts/generate-bank-audio.py --workdir "${WORK}" --threads "${THREADS}" --tokens-file "${PARTS[$i]}"
done
rm -f "${TOKENS}".part-*.json
run "2/5 识别检查（Whisper）" "${PY}" scripts/audit-bank-audio.py --workdir "${WORK}" --threads "${THREADS}" --tokens-file "${TOKENS}"
# Scope the retake to this batch. Without --allow-incomplete the retry first
# re-audits the whole bank, which re-judges older evidence outside this batch.
run "3/5 有差异的放慢重录" "${PY}" scripts/retry-bank-audio.py --workdir "${WORK}" --threads "${THREADS}" --tokens-file "${TOKENS}" --allow-incomplete --stream-retries
run "4/5 同步清单" "${PY}" scripts/generate-bank-audio.py --workdir "${WORK}" --sync-only
say "4/5 复听队列"
node scripts/build-review-queue.mjs >> "${LOG}" 2>&1 || say "复听队列没有重建（见日志末尾），继续校验"
say "5/5 校验"
if node scripts/validate-bank-audio.mjs >> "${LOG}" 2>&1; then say "校验通过"; else say "校验没有通过（见日志末尾）"; fi
node -e 'const v=require("./data/audio/validation.json");console.log(JSON.stringify({ok:v.ok,required:v.required,generated:v.generated,audited:v.audited,unresolved:v.unresolved,errors:(v.errors||[]).length}))' >> "${STATUS}" 2>/dev/null
say "DONE（还没有提交，等 Claude 检查）"
