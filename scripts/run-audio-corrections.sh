#!/bin/bash
# Apply one reviewed input-correction plan end to end on the authoring Mac:
#   phonemes from reviewed readings -> correct-bank-audio.py (keeps the real
#   ASR of the old take, sets the new input, regenerates, rechecks) ->
#   large-v3-turbo recheck of what still differs -> sync, archive replaced takes,
#   review queue -> validate.
# Usage (from the repository root):
#   caffeinate -dimsu bash scripts/run-audio-corrections.sh docs/audio-corrections-2026-12.json
# Progress goes to ${TOEIC_TTS_DIR}/batch-status.txt; full output to
# ${TOEIC_TTS_DIR}/logs/corrections-<name>.log. Nothing is committed or pushed.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "${ROOT}" || exit 1
PLAN="${1:?correction plan JSON}"
WORK="${TOEIC_TTS_DIR:-${HOME}/.local/share/toeic-kokoro}"
PY="${WORK}/venv/bin/python"
THREADS="${THREADS:-4}"
NAME="$(basename "${PLAN}" .json)"
LOG="${WORK}/logs/corrections-${NAME}.log"
STATUS="${WORK}/batch-status.txt"
FILLED="${WORK}/tmp/${NAME}-filled.json"
TOKENS="${WORK}/tmp/${NAME}-tokens.json"
REVIEW="${WORK}/tmp/${NAME}-review.json"
export PATH="/usr/local/bin:/opt/homebrew/bin:${HOME}/.homebrew/bin:${PATH}"
mkdir -p "${WORK}/logs" "${WORK}/tmp"
say() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "${STATUS}"; }
fail() { say "FAILED: $*"; say "详细信息在 ${LOG}"; exit 1; }
run() { local label="$1"; shift; say "$label"; "$@" >> "${LOG}" 2>&1 || fail "$label"; }

[ -x "${PY}" ] || { echo "找不到录音环境 ${PY}"; exit 1; }
command -v node >/dev/null || { echo "找不到 node"; exit 1; }
# An interrupted run leaves only audio and its indexes changed: the same plan resumes.
CHANGED="$(git status --porcelain)"
if [ -z "${CHANGED}" ]; then
  : > "${STATUS}"; say "START ${NAME} (threads ${THREADS})"
elif ! printf '%s\n' "${CHANGED}" | grep -qvE '^.. "?(audio/|data/audio/)'; then
  say "RESUME ${NAME}：接着上次没做完的部分 (threads ${THREADS})"
else
  git status --short | head -20 | tee -a "${STATUS}"; fail "仓库里有录音以外的改动，先处理再录"
fi
if [ -f "${WORK}/bank-processes.json" ]; then
  for pid in $(node -e 'const p=require(process.argv[1]).processes||{};console.log(Object.values(p).map(x=>x.pid).filter(Boolean).join(" "))' "${WORK}/bank-processes.json"); do
    if ps -p "$pid" -o command= 2>/dev/null | grep -q 'bank-audio\|retry-bank\|correct-bank'; then fail "录音进程 $pid 还在运行"; fi
  done
  mv "${WORK}/bank-processes.json" "${WORK}/bank-processes.json.before-${NAME}"
fi

run "1/5 根据核对过的读音生成音素" "${PY}" scripts/fill-correction-phonemes.py "${PLAN}" --out "${FILLED}"
node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const t=p.entries.map(e=>e.token);
  if(new Set(t).size!==t.length)throw Error("duplicate tokens");fs.writeFileSync(process.argv[2],JSON.stringify(t));console.log(t.length+" tokens")' "${FILLED}" "${TOKENS}" >> "${LOG}" 2>&1 || fail "读取修正清单"
COUNT="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).length)' "${TOKENS}")"
run "2/5 预检修正清单（${COUNT} 条）" "${PY}" scripts/correct-bank-audio.py --plan "${FILLED}" --workdir "${WORK}"
run "2/5 修正读音并重录（${COUNT} 条）" "${PY}" scripts/correct-bank-audio.py --plan "${FILLED}" --workdir "${WORK}" --threads "${THREADS}" --apply

# What still differs is rechecked with the stronger model; the review page only
# lists recordings that have that check.
STRONG="$(node -e 'const fs=require("fs");const t=JSON.parse(fs.readFileSync(process.argv[1]));const out=[],banks=new Set(),audits={};
  for(const token of t){const [language,bank,...rest]=token.split(":"),file=`data/audio/audit/${language}/${bank}.json`;
    audits[file]??=JSON.parse(fs.readFileSync(file,"utf8"));
    if(audits[file].records[rest.join(":")]?.status==="review"){out.push(token);banks.add(bank);}}
  fs.writeFileSync(process.argv[2],JSON.stringify(out));console.log([out.length,...banks].join(" "))' "${TOKENS}" "${REVIEW}")" || fail "挑出需要复查的录音"
STRONG_COUNT="${STRONG%% *}"
if [ "${STRONG_COUNT}" -gt 0 ]; then
  STRONG_BANKS="${STRONG#* }"
  # shellcheck disable=SC2086 # one argument per bank name
  run "3/5 强模型复查（large-v3-turbo）${STRONG_COUNT} 条" "${PY}" scripts/audit-bank-audio.py --workdir "${WORK}" --threads "${THREADS}" --model whisper-large-v3-turbo --individual-only --tokens-file "${REVIEW}" --banks ${STRONG_BANKS}
else
  say "3/5 没有需要强模型复查的录音"
fi

run "4/5 同步清单" "${PY}" scripts/generate-bank-audio.py --workdir "${WORK}" --sync-only
run "4/5 归档被替换的旧录音" node scripts/archive-bank-audio-history.mjs --apply
run "4/5 复听队列" node scripts/build-review-queue.mjs
say "5/5 校验"
RESULT="${WORK}/tmp/corrections-${NAME}-validation.json"
if node scripts/validate-bank-audio.mjs > "${RESULT}" 2>> "${LOG}"; then say "校验通过"; else say "校验没有通过（见 ${RESULT}）"; fi
node -e 'const v=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(JSON.stringify({ok:v.ok,required:v.required,generated:v.generated,audited:v.audited,unresolved:v.unresolved,errors:(v.errors||[]).length}))' "${RESULT}" | tee -a "${STATUS}"
say "DONE（还没有提交，等 Claude 检查）"
