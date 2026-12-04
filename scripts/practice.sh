#!/usr/bin/env bash
# Practice deployment on Stellar testnet with TEAM STAND-IN keys for the two
# outside people. Not the replay: the replay uses the outside people's own keys,
# which they hold. Test token only (TUSDC, issued here, the same Stellar Asset
# Contract path as Circle's testnet USDC). Keys live in the Stellar CLI's own
# key store under the kp- prefix, never in this repository.
#
#   scripts/practice.sh setup     accounts, token, both multisigs, escrow, case contract
#   scripts/practice.sh run       deposits, funding, release, refused team-only release,
#                                 refund through the resolver multisig, refund credited,
#                                 backup release, result approved (24-hour wait starts)
#   scripts/practice.sh payout    after the wait: recovery paid in, claims, solvency
#
# Addresses go to testnet/practice/state.env, every transaction to
# testnet/practice/transactions.md, refusals to testnet/practice/refusals.md.
set -euo pipefail
cd "$(dirname "$0")/.."
export STELLAR_NETWORK=testnet
OUT=testnet/practice
mkdir -p "$OUT"
STATE="$OUT/state.env"
TXS="$OUT/transactions.md"
REF="$OUT/refusals.md"
ESCROW_WASM=spike/wasm/tw_escrow_multi_release_develop_v2.wasm
CASE_WASM=target/wasm32v1-none/release/case_funding.wasm
U=10000000 # one TUSDC at 7 decimals

A() { stellar keys address "$1"; }
save() { echo "$1=$2" >>"$STATE"; export "$1=$2"; }
[ -f "$STATE" ] && source "$STATE"

# Run a command, log its transaction hash with a label.
tx() {
  local label="$1"; shift
  local err; err=$(mktemp)
  if ! out=$("$@" 2>"$err"); then
    cat "$err" >&2; rm -f "$err"; echo "failed: $label" >&2; return 1
  fi
  local h; h=$(grep -oE '[0-9a-f]{64}' "$err" | tail -1 || true)
  rm -f "$err"
  [ -n "$h" ] && echo "| $label | [${h:0:12}…](https://stellar.expert/explorer/testnet/tx/$h) |" >>"$TXS"
  printf '%s' "$out"
}

# A step that must be refused: record the error, fail if it went through.
refused() {
  local label="$1"; shift
  local err; err=$(mktemp)
  if "$@" >/dev/null 2>"$err"; then
    echo "NOT REFUSED: $label" >&2; rm -f "$err"; return 1
  fi
  local why; why=$(grep -oE 'Error\([A-Za-z]+, #?[A-Za-z0-9]+\)|tx_bad_auth[a-z_]*|[A-Za-z]+Error::[A-Za-z]+|NotAuthorized|"[A-Za-z]*Unauthorized[A-Za-z]*"' "$err" | head -1 || true)
  echo "| $label | ${why:-refused} |" >>"$REF"
  rm -f "$err"
  echo "refused as expected: $label (${why:-refused})"
}

# Build an escrow call whose source is a multisig account and simulate it.
# Fails loudly if it cannot be built, so a later refusal can only come from signing.
build_multisig() {
  local acct="$1"; shift
  stellar contract invoke --id "$ESC" --source "$acct" --build-only -- "$@" \
    | stellar tx simulate --source-account "$acct"
}

# Sign a built transaction with the given keys and send it; the multisig's
# thresholds decide whether it passes.
#   cosign <label> <multisig address> "<key> <key>" <escrow function> <args...>
cosign() {
  local label="$1" acct="$2" keys="$3"; shift 3
  local x; x=$(build_multisig "$acct" "$@")
  [ -n "$x" ] || { echo "could not build: $label" >&2; exit 1; }
  for k in $keys; do x=$(echo "$x" | stellar tx sign --sign-with-key "$k"); done
  echo "$x" | stellar tx send >/dev/null || return 1
  local h; h=$(echo "$x" | stellar tx hash)
  echo "| $label | [${h:0:12}…](https://stellar.expert/explorer/testnet/tx/$h) |" >>"$TXS"
}

setup() {
  : >"$STATE"
  printf '# Practice deployment transactions (team stand-in keys, test token)\n\n| Step | Transaction |\n|---|---|\n' >"$TXS"
  printf '# Refusals on the practice deployment\n\n| Attempt | Error |\n|---|---|\n' >"$REF"
  for k in kp-deployer kp-issuer kp-team1 kp-team2 kp-outside kp-backup kp-lawfirm kp-platform kp-twfee kp-b1 kp-b2 kp-b3 kp-resolver kp-admin; do
    stellar keys generate "$k" --fund --overwrite >/dev/null 2>&1 || stellar keys fund "$k" >/dev/null
  done
  save ISS "$(A kp-issuer)"
  for k in kp-lawfirm kp-twfee kp-platform kp-b1 kp-b2 kp-b3; do
    tx "Trustline: $k" stellar tx new change-trust --source "$k" --line "TUSDC:$ISS" >/dev/null
  done
  save TOK "$(tx 'Deploy TUSDC token contract' stellar contract asset deploy --asset "TUSDC:$ISS" --source kp-issuer)"
  for k in kp-b1 kp-b2 kp-b3 kp-lawfirm; do
    tx "Mint 100 TUSDC to $k" stellar contract invoke --id "$TOK" --source kp-issuer --send=yes -- mint --to "$(A $k)" --amount $((100 * U)) >/dev/null
  done

  # Escrow, initialised while the admin account still has its master key.
  local H; H=$(tx 'Upload escrow WASM' stellar contract upload --wasm "$ESCROW_WASM" --source kp-deployer)
  save ESC "$(tx 'Deploy escrow' stellar contract deploy --wasm-hash "$H" --source kp-deployer -- --admin "$(A kp-admin)" --approved_wasm_hash "$H")"
  python3 - "$OUT/escrow.json" <<PY
import json, sys
step = lambda amt: {"description": "practice step", "status": "pending", "evidence": "",
  "approvals": {"target": 2, "approval_count": 0, "approved_by": []}, "amount": str(amt),
  "dispute": {"is_disputed": False, "reason": "", "resolved": False}, "released": False,
  "receiver": "$(A kp-lawfirm)"}
json.dump({"engagement_id": "practice-1", "title": "Practice listing", "description": "Practice deployment with team stand-in keys. Not a real case.",
  "platform_fee": 0, "receiver_memo": 0, "trustline": {"address": "$TOK"},
  "roles": {"approvers": ["$(A kp-outside)", "$(A kp-team1)", "$(A kp-team2)"],
            "service_providers": ["$(A kp-lawfirm)"], "platform": "$(A kp-platform)",
            "release_signers": ["$(A kp-outside)", "$(A kp-backup)"],
            "dispute_resolvers": ["$(A kp-resolver)"], "admin": "$(A kp-admin)", "observers": []},
  "milestones": [step(30 * $U), step(30 * $U), step(40 * $U)]}, open(sys.argv[1], "w"), indent=1)
PY
  tx 'Initialise escrow (3 steps: 30, 30, 40)' stellar contract invoke --id "$ESC" --source kp-admin --send=yes -- initialize_escrow --escrow_properties-file-path "$OUT/escrow.json" >/dev/null

  # Both multisigs: outside keys weight 2, team keys weight 1, thresholds 3, master 0.
  for m in kp-resolver kp-admin; do
    for s in kp-outside kp-backup; do
      tx "$m: add $s (weight 2)" stellar tx new set-options --source "$m" --signer "$(A $s)" --signer-weight 2 >/dev/null
    done
    for s in kp-team1 kp-team2; do
      tx "$m: add $s (weight 1)" stellar tx new set-options --source "$m" --signer "$(A $s)" --signer-weight 1 >/dev/null
    done
    tx "$m: thresholds 3, master key weight 0" stellar tx new set-options --source "$m" --low-threshold 3 --med-threshold 3 --high-threshold 3 --master-weight 0 >/dev/null
  done
  save RESOLVER "$(A kp-resolver)"
  save ADMIN "$(A kp-admin)"

  # Case funding contract.
  stellar contract build --manifest-path contracts/case_funding/Cargo.toml >/dev/null 2>&1
  local now; now=$(date +%s)
  python3 - "$OUT/terms.json" <<PY
import json, sys
json.dump({"token": "$TOK", "escrow": "$ESC", "law_firm": "$(A kp-lawfirm)",
  "admin": "$ADMIN", "pauser": "$ADMIN", "team": ["$(A kp-team1)", "$(A kp-team2)"],
  "outside": "$(A kp-outside)", "backup": "$(A kp-backup)", "resolver": "$RESOLVER",
  "backers": ["$(A kp-b1)", "$(A kp-b2)", "$(A kp-b3)"],
  "target": str(100 * $U), "cap": str(10000 * $U), "backers_part": str(100 * $U), "fee_bps": 0,
  "fund_deadline": $now + 6 * 3600, "end_date": $now + 30 * 86400}, open(sys.argv[1], "w"), indent=1)
PY
  save CASE "$(tx 'Deploy case funding contract (practice terms)' stellar contract deploy --wasm "$CASE_WASM" --source kp-deployer -- --terms-file-path "$OUT/terms.json")"
  echo "setup done: escrow $ESC, case $CASE"
}

run() {
  local C=(stellar contract invoke --id "$CASE" --send=yes)
  local E=(stellar contract invoke --id "$ESC" --send=yes)
  tx 'Backer 1 deposits 50' "${C[@]}" --source kp-b1 -- deposit --from kp-b1 --amount $((50 * U)) >/dev/null
  tx 'Backer 2 deposits 30' "${C[@]}" --source kp-b2 -- deposit --from kp-b2 --amount $((30 * U)) >/dev/null
  tx 'Backer 3 deposits 20' "${C[@]}" --source kp-b3 -- deposit --from kp-b3 --amount $((20 * U)) >/dev/null
  stellar contract invoke --id "$ESC" --source kp-deployer -- get_escrow >"$OUT/expected_escrow.json"
  tx 'Case contract funds the escrow (100, one call)' "${C[@]}" --source kp-team1 -- fund_escrow --signer kp-team1 --expected-file-path "$OUT/expected_escrow.json" >/dev/null

  # Step 0: two team approvals, released by the outside signer (stand-in).
  tx 'Step 0 approved (team 1)' "${E[@]}" --source kp-team1 -- approve_milestones --milestone_indices '[0]' --approver kp-team1 >/dev/null
  tx 'Step 0 approved (team 2)' "${E[@]}" --source kp-team2 -- approve_milestones --milestone_indices '[0]' --approver kp-team2 >/dev/null
  refused 'Team-only release of step 0 (team 1 is not a release signer)' "${E[@]}" --source kp-team1 -- release_funds --release_signer kp-team1 --trustless_work_address "$(A kp-twfee)" --milestone_indices '[0]'
  tx 'Step 0 released by the outside signer' "${E[@]}" --source kp-outside -- release_funds --release_signer kp-outside --trustless_work_address "$(A kp-twfee)" --milestone_indices '[0]' >/dev/null

  # Step 1: missed, disputed, refunded to the case contract by the resolver multisig.
  tx 'Step 1 disputed (team 1)' "${E[@]}" --source kp-team1 -- dispute_milestones --signer kp-team1 --milestone_indices '[1]' --reason "Practice: step deadline passed" >/dev/null
  run2
}

# Second half of the run, from the resolver multisig on.
run2() {
  local C=(stellar contract invoke --id "$CASE" --send=yes)
  local E=(stellar contract invoke --id "$ESC" --send=yes)
  local RES=(resolve_dispute --dispute_resolver "$RESOLVER" --trustless_work_address "$(A kp-twfee)" --milestone_indices '[1]' --distributions "{\"$CASE\":\"$((30 * U))\"}")
  if cosign 'two team keys' "$RESOLVER" "kp-team1 kp-team2" "${RES[@]}" 2>"$OUT/.err"; then
    echo "NOT REFUSED: resolver multisig with two team keys" >&2; exit 1
  fi
  local why; why=$(grep -oiE 'tx_?bad_?auth[a-z_]*' "$OUT/.err" | head -1 || true)
  [ -n "$why" ] || { cat "$OUT/.err" >&2; echo "refused for another reason" >&2; exit 1; }
  echo "| Resolver multisig signed by two team keys (weight 2 of 3) | $why |" >>"$REF"
  rm -f "$OUT/.err"
  echo "refused as expected: resolver multisig with two team keys"
  cosign 'Step 1 refunded to the case contract (resolver multisig: outside + team 1)' "$RESOLVER" "kp-outside kp-team1" "${RES[@]}"
  tx 'Case contract credits step 1 (29.91)' "${C[@]}" --source kp-team1 -- record_refund --signer kp-team1 --step 1 >/dev/null

  # Step 2: approved, released by the named backup (key-loss drill practice).
  tx 'Step 2 approved (team 1)' "${E[@]}" --source kp-team1 -- approve_milestones --milestone_indices '[2]' --approver kp-team1 >/dev/null
  tx 'Step 2 approved (outside signer)' "${E[@]}" --source kp-outside -- approve_milestones --milestone_indices '[2]' --approver kp-outside >/dev/null
  tx 'Step 2 released by the named backup' "${E[@]}" --source kp-backup -- release_funds --release_signer kp-backup --trustless_work_address "$(A kp-twfee)" --milestone_indices '[2]' >/dev/null

  # Result: Won, team 1 and the outside signer; the 24-hour wait starts.
  tx 'Result Won approved (team 1)' "${C[@]}" --source kp-team1 -- approve_result --signer kp-team1 --outcome Won >/dev/null
  refused 'Pay-in before the result is final' "${C[@]}" --source kp-lawfirm -- pay_in --amount $((10 * U))
  tx 'Result Won approved (outside signer): 24-hour wait starts' "${C[@]}" --source kp-outside -- approve_result --signer kp-outside --outcome Won >/dev/null
  stellar contract invoke --id "$CASE" --source kp-deployer -- solvency | tee "$OUT/solvency_after_run.json"
  echo "run done. After 24 hours: scripts/practice.sh payout"
}

payout() {
  local C=(stellar contract invoke --id "$CASE" --send=yes)
  tx 'Law firm pays in 40 (no more than the deposits)' "${C[@]}" --source kp-lawfirm -- pay_in --amount $((40 * U)) >/dev/null
  for b in kp-b1 kp-b2 kp-b3; do
    tx "$b claims" "${C[@]}" --source "$b" -- claim --who "$b"
    echo
  done
  refused 'Backer 1 claims twice' "${C[@]}" --source kp-b1 -- claim --who kp-b1
  stellar contract invoke --id "$CASE" --source kp-deployer -- solvency | tee "$OUT/solvency_after_payout.json"
}

"${1:?usage: practice.sh setup|run|run2|payout}"
