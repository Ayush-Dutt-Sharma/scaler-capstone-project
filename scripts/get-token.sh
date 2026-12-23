#!/bin/sh
callback=https://oauth.pstmn.io/v1/callback
jar=$(mktemp)
trap 'rm -f "$jar"' EXIT

page=$(curl -s -c "$jar" -o /dev/null -w '%{redirect_url}' \
  "http://localhost:3001/oidc/auth?client_id=test-client&response_type=code&scope=openid&redirect_uri=$callback")

code=$(curl -s -L --proto-redir '=http' -b "$jar" -c "$jar" -o /dev/null -D - \
  --data-urlencode "email=$1" --data-urlencode "password=$2" "$page" |
  grep -o 'code=[^&]*' | cut -d= -f2)

curl -s -u "test-client:$(grep '^OIDC_CLIENT_SECRET=' .env | cut -d= -f2-)" \
  -d grant_type=authorization_code -d "code=$code" -d "redirect_uri=$callback" \
  http://localhost:3001/oidc/token | sed 's/.*"access_token":"\([^"]*\)".*/\1/'
