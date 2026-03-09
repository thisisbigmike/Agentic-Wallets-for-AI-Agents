#!/usr/bin/env bash
set -euo pipefail

npm run demo -- --agents 3 --rounds 2 --airdrop 1 --transfer 0.001 --retain 0.01 --min-floor 0.01 --max-daily-spend 0.01 --allow-targets '*' --engine openclaw
