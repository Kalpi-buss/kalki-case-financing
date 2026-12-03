#!/usr/bin/env bash
# Fresh practice listings for the app's end-to-end test, on Stellar testnet.
# Same flow as scripts/practice.sh (team stand-in keys for both outside people,
# a test token issued here), but the backers act through the web app, and the
# times are minutes, not days, so one test run reaches every state:
#
#   listing A ("app-a"): target 100, steps 30/30/40. Backers deposit in the app,
#                        the team funds the escrow and runs the steps, the end
#                        date passes, backers claim what came back.
#   listing B ("app-b"): target 100, never reached. Backers deposit in the app,
#                        the deadline passes, backers take their deposits back.
#
#   e2e/listing.sh setup   keys, token, multisigs, escrow, both case contracts
#   e2e/listing.sh mint <key> <whole TUSDC>
#   e2e/listing.sh steps   funding, release by the outside stand-in, a step
#                          returned through the resolver multisig and credited,
#                          release by the backup stand-in
#
# Keys live in the Stellar CLI's own store under the ka- prefix, never in this
# repository. Addresses go to public/cases.json (public addresses only) and
# every transaction to e2e/.state/transactions.md.
set -euo pipefail
cd "$(dirname "$0")/.."
export STELLAR_NETWORK=testnet
ST=e2e/.state
mkdir -p "$ST"
ENV="$ST/listing.env"
TXS="$ST/transactions.md"
ESCROW_WASM=spike/wasm/tw_escrow_multi_release_develop_v2.wasm
CASE_WASM=target/wasm32v1-none/release/case_funding.wasm
U=10000000
# Minutes from the case contracts' deployment.
DEADLINE_MIN=${DEADLINE_MIN:-12}
END_MIN=${END_MIN:-22}

A() { stellar keys address "$1"; }
save() { echo "$1=$2" >>"$ENV"; export "$1=$2"; }
[ -f "$ENV" ] && source "$ENV"

tx() {
  local label="$1"; shift
  local err; err=$(mktemp)
  # Retry only when the request never reached the network (connection errors),
  # so a transaction is never sent twice.
  local try=1
  until out=$("$@" 2>"$err"); do
    if [ $try -lt 5 ] && grep -qiE 'client error \(Connect\)|error sending request|connection (refused|reset)|dns error' "$err"; then
      echo "network error on: $label (try $try), retrying" >&2; try=$((try+1)); sleep $((try*3)); continue
    fi
    cat "$err" >&2; rm -f "$err"; echo "failed: $label" >&2; return 1
  done
  local h; h=$(grep -oE '[0-9a-f]{64}' "$err" | tail -1 || true)
  rm -f "$err"
  [ -n "$h" ] && echo "| $label | https://stellar.expert/explorer/testnet/tx/$h |" >>"$TXS"
  printf '%s' "$out"
}

build_multisig() {
  local acct="$1"; shift
  stellar contract invoke --id "$ESC" --source "$acct" --build-only -- "$@" \
    | stellar tx simulate --source-account "$acct"
}

cosign() {
  local label="$1" acct="$2" keys="$3"; shift 3
  local x; x=$(build_multisig "$acct" "$@")
  [ -n "$x" ] || { echo "could not build: $label" >&2; exit 1; }
  for k in $keys; do x=$(echo "$x" | stellar tx sign --sign-with-key "$k"); done
  echo "$x" | stellar tx send >/dev/null || return 1
  local h; h=$(echo "$x" | stellar tx hash)
  echo "| $label | https://stellar.expert/explorer/testnet/tx/$h |" >>"$TXS"
}

latest_ledger() {
  curl -s https://soroban-testnet.stellar.org -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getLatestLedger"}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["result"]["sequence"])'
}

setup() {
  : >"$ENV"
  printf '# App test listings: transactions (team stand-in keys, test token)\n\n| Step | Transaction |\n|---|---|\n' >"$TXS"
  # Team-side keys get test XLM. The three backer wallets get test XLM only:
  # the app adds their TUSDC trustline. ka-b3 is not on either backer list.
  for k in ka-deployer ka-issuer ka-team1 ka-team2 ka-outside ka-backup ka-lawfirm ka-platform ka-twfee ka-resolver ka-admin ka-b1 ka-b2 ka-b3; do
    stellar keys generate "$k" --fund --overwrite >/dev/null 2>&1 || stellar keys fund "$k" >/dev/null
  done
  save ISS "$(A ka-issuer)"
  save FIRST_LEDGER "$(latest_ledger)"
  for k in ka-lawfirm ka-twfee ka-platform; do
    tx "Trustline: $k" stellar tx new change-trust --source "$k" --line "TUSDC:$ISS" >/dev/null
  done
  save TOK "$(tx 'Deploy TUSDC token contract' stellar contract asset deploy --asset "TUSDC:$ISS" --source ka-issuer)"

  local H; H=$(tx 'Upload escrow WASM' stellar contract upload --wasm "$ESCROW_WASM" --source ka-deployer)
  save ESC "$(tx 'Deploy escrow' stellar contract deploy --wasm-hash "$H" --source ka-deployer -- --admin "$(A ka-admin)" --approved_wasm_hash "$H")"
  python3 - "$ST/escrow.json" <<PY
import json, sys
def step(amt, name):
  return {"description": name, "status": "pending", "evidence": "",
  "approvals": {"target": 2, "approval_count": 0, "approved_by": []}, "amount": str(amt),
  "dispute": {"is_disputed": False, "reason": "", "resolved": False}, "released": False,
  "receiver": "$(A ka-lawfirm)"}
json.dump({"engagement_id": "practice-app-a", "title": "Practice listing A (app test)",
  "description": "Practice deployment with team stand-in keys for the outside people. Not a real case.",
  "platform_fee": 0, "receiver_memo": 0, "trustline": {"address": "$TOK"},
  "roles": {"approvers": ["$(A ka-outside)", "$(A ka-team1)", "$(A ka-team2)"],
            "service_providers": ["$(A ka-lawfirm)"], "platform": "$(A ka-platform)",
            "release_signers": ["$(A ka-outside)", "$(A ka-backup)"],
            "dispute_resolvers": ["$(A ka-resolver)"], "admin": "$(A ka-admin)", "observers": []},
  "milestones": [step(30 * $U, "Practice step 1"), step(30 * $U, "Practice step 2"), step(40 * $U, "Practice step 3")]},
  open(sys.argv[1], "w"), indent=1)
PY
  tx 'Initialise escrow (3 steps: 30, 30, 40)' stellar contract invoke --id "$ESC" --source ka-admin --send=yes -- initialize_escrow --escrow_properties-file-path "$ST/escrow.json" >/dev/null

  for m in ka-resolver ka-admin; do
    for s in ka-outside ka-backup; do
      tx "$m: add $s (weight 2)" stellar tx new set-options --source "$m" --signer "$(A $s)" --signer-weight 2 >/dev/null
    done
    for s in ka-team1 ka-team2; do
      tx "$m: add $s (weight 1)" stellar tx new set-options --source "$m" --signer "$(A $s)" --signer-weight 1 >/dev/null
    done
    tx "$m: thresholds 3, master key weight 0" stellar tx new set-options --source "$m" --low-threshold 3 --med-threshold 3 --high-threshold 3 --master-weight 0 >/dev/null
  done
  save RESOLVER "$(A ka-resolver)"
  save ADMIN "$(A ka-admin)"

  stellar contract build --manifest-path contracts/case_funding/Cargo.toml >/dev/null 2>&1
  local now; now=$(date +%s)
  local dl=$((now + DEADLINE_MIN * 60)) end=$((now + END_MIN * 60))
  for which in a b; do
    python3 - "$ST/terms-$which.json" <<PY
import json, sys
json.dump({"token": "$TOK", "escrow": "$ESC", "law_firm": "$(A ka-lawfirm)",
  "admin": "$ADMIN", "pauser": "$ADMIN", "team": ["$(A ka-team1)", "$(A ka-team2)"],
  "outside": "$(A ka-outside)", "backup": "$(A ka-backup)", "resolver": "$RESOLVER",
  "backers": ["$(A ka-b1)", "$(A ka-b2)"],
  "target": str(100 * $U), "cap": str(10000 * $U), "backers_part": str(100 * $U), "fee_bps": 0,
  "fund_deadline": $dl, "end_date": $end + (60 if "$which" == "a" else 0)}, open(sys.argv[1], "w"), indent=1)
PY
  done
  save CASE_A "$(tx 'Deploy case funding contract A (practice terms)' stellar contract deploy --wasm "$CASE_WASM" --source ka-deployer -- --terms-file-path "$ST/terms-a.json")"
  save CASE_B "$(tx 'Deploy case funding contract B (practice terms, target not reached)' stellar contract deploy --wasm "$CASE_WASM" --source ka-deployer -- --terms-file-path "$ST/terms-b.json")"
  write_cases
  echo "setup done: escrow $ESC, case A $CASE_A, case B $CASE_B"
}

# public/cases.json: what the app lists. Public addresses and labels only.
write_cases() {
  python3 - <<PY
import json
p = "public/cases.json"
try:
  doc = json.load(open(p))
except FileNotFoundError:
  doc = {"cases": []}
keep = [c for c in doc["cases"] if not c["id"].startswith("practice-app-")]
asset = {"code": "TUSDC", "issuer": "$ISS", "contract": "$TOK"}
steps = ["Practice step 1", "Practice step 2", "Practice step 3"]
keep += [
 {"id": "practice-app-a", "title": "Practice listing A", "kind": "practice",
  "summary": "App test listing: backers deposit in the app, the team runs the steps with stand-in keys, then backers claim what came back.",
  "case": "$CASE_A", "escrow": "$ESC", "asset": asset, "steps": steps, "first_ledger": $FIRST_LEDGER},
 {"id": "practice-app-b", "title": "Practice listing B", "kind": "practice",
  "summary": "App test listing whose target is never reached: backers take their deposits back after the deadline.",
  "case": "$CASE_B", "escrow": "$ESC", "escrow_unused": True, "asset": asset, "steps": steps, "first_ledger": $FIRST_LEDGER},
]
doc["cases"] = keep
json.dump(doc, open(p, "w"), indent=1)
open(p, "a").write("\n")
PY
  # The e2e run serves a built copy; give it the new listings too.
  if [ -d dist ]; then cp public/cases.json dist/cases.json; fi
}

mint() {
  tx "Mint $2 TUSDC to $1" stellar contract invoke --id "$TOK" --source ka-issuer --send=yes -- mint --to "$(A "$1")" --amount $(($2 * U)) >/dev/null
}

steps() {
  local C=(stellar contract invoke --id "$CASE_A" --send=yes)
  local E=(stellar contract invoke --id "$ESC" --send=yes)
  stellar contract invoke --id "$ESC" --source ka-deployer -- get_escrow >"$ST/expected_escrow.json"
  tx 'Case contract A funds the escrow (100, one call)' "${C[@]}" --source ka-team1 -- fund_escrow --signer ka-team1 --expected-file-path "$ST/expected_escrow.json" >/dev/null
  tx 'Step 1 approved (team 1)' "${E[@]}" --source ka-team1 -- approve_milestones --milestone_indices '[0]' --approver ka-team1 >/dev/null
  tx 'Step 1 approved (team 2)' "${E[@]}" --source ka-team2 -- approve_milestones --milestone_indices '[0]' --approver ka-team2 >/dev/null
  tx 'Step 1 released by the outside signer (stand-in)' "${E[@]}" --source ka-outside -- release_funds --release_signer ka-outside --trustless_work_address "$(A ka-twfee)" --milestone_indices '[0]' >/dev/null
  tx 'Step 2 disputed (team 1)' "${E[@]}" --source ka-team1 -- dispute_milestones --signer ka-team1 --milestone_indices '[1]' --reason "Practice: step deadline passed" >/dev/null
  cosign 'Step 2 returned to case contract A (resolver multisig: outside stand-in + team 1)' "$RESOLVER" "ka-outside ka-team1" \
    resolve_dispute --dispute_resolver "$RESOLVER" --trustless_work_address "$(A ka-twfee)" --milestone_indices '[1]' --distributions "{\"$CASE_A\":\"$((30 * U))\"}"
  tx 'Case contract A credits step 2 (29.91)' "${C[@]}" --source ka-team1 -- record_refund --signer ka-team1 --step 1 >/dev/null
  tx 'Step 3 approved (team 1)' "${E[@]}" --source ka-team1 -- approve_milestones --milestone_indices '[2]' --approver ka-team1 >/dev/null
  tx 'Step 3 approved (outside signer, stand-in)' "${E[@]}" --source ka-outside -- approve_milestones --milestone_indices '[2]' --approver ka-outside >/dev/null
  tx 'Step 3 released by the named backup (stand-in)' "${E[@]}" --source ka-backup -- release_funds --release_signer ka-backup --trustless_work_address "$(A ka-twfee)" --milestone_indices '[2]' >/dev/null
  echo "steps done"
}

cmd="${1:?usage: listing.sh setup|mint <key> <amount>|steps}"; shift
"$cmd" "$@"
