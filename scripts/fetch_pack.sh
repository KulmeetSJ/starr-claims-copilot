#!/bin/bash
# Downloads the Starr claims pack into data/ (claims are git-ignored; policies + gold set are committed).
set -e
cd "$(dirname "$0")/.."
mkdir -p data && cd data
curl -sL -o /tmp/starr_pack.zip "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832538736-starr_claims_v1.zip"
unzip -q -o /tmp/starr_pack.zip -d /tmp/starr_pack
cp -r /tmp/starr_pack/claims ./claims
cp -r /tmp/starr_pack/policies ./policies
cp /tmp/starr_pack/claims_index.json /tmp/starr_pack/gold_set_20.json .
echo "pack ready in data/"
