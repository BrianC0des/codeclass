#!/usr/bin/env bash
# Runs the --switch network code inside a private network namespace, so the real network is never touched.
# Needs unprivileged user namespaces, dnsmasq and python3. Run: bash tests/switch_test.sh
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "${1:-}" != inside ]]; then exec unshare -Urnm bash "$0" inside; fi

fail=0
ok() { if eval "$2"; then echo "  ok    $1"; else echo "  FAIL  $1"; fail=1; fi; }
work="$(mktemp -d)"
cp "$ROOT/coderoom" "$work/"
cd "$work" || exit 1
sed -i '/^CMD=/,$d' coderoom
# Already root in here: sudo runs the command, and the system firewall and NetworkManager stay out of it.
mkdir bin
printf '#!/bin/sh\nexec "$@"\n' > bin/sudo
printf '#!/bin/sh\nexit 1\n' | tee bin/ufw bin/firewall-cmd bin/nmcli >/dev/null
printf '#!/bin/sh\nexec %s --user=root --dhcp-leasefile=/dev/null "$@"\n' "$(command -v dnsmasq)" > bin/dnsmasq
chmod +x bin/*
export PATH="$work/bin:$PATH"

ip link set lo up
ip link add sw0 type veth peer name pc0
# The student PC gets its own network, or the kernel drops its packets as coming from this machine.
unshare -n sleep 120 & pc=$!
sleep 0.3
ip link set pc0 netns $pc
nsenter -t $pc -n ip link set pc0 up
ip link set sw0 up
ip addr add 10.5.5.5/24 dev sw0
ip link add up0 type dummy; ip link set up0 up; ip addr add 10.9.9.2/24 dev up0; ip route add default via 10.9.9.1 dev up0

ok "refuses the internet connection" "! bash -c 'source ./coderoom; setup_switch_network up0 192.168.10.1/24 8080' >/dev/null"
ok "leaves that connection alone" "ip addr show up0 | grep -q 10.9.9.2"
ok "refuses a network that is not /24" "! bash -c 'source ./coderoom; setup_switch_network sw0 192.168.10.1/16 8080' >/dev/null"
missing="$(bash -c 'source ./coderoom; cmd_start --switch' 2>&1)"
ok "explains a missing value" "[[ '$missing' == *'needs a value'* ]]"

bash -c 'source ./coderoom; setup_switch_network sw0 192.168.10.1/24 8080; touch ready; sleep 60 & echo $! > sleeper; wait $!' > out.log 2>&1 &
pid=$!
for _ in $(seq 50); do [[ -f ready ]] && break; sleep 0.1; done
ok "gives the switch side its address" "ip addr show sw0 | grep -q 192.168.10.1/24"
ok "address server is running" "grep -q 'DHCP active' out.log"
# Ask for an address as a student PC would.
offer="$(nsenter -t $pc -n python3 - <<'PYEOF' 2>&1
import socket, struct
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
s.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, b"pc0")
s.bind(("", 68))
# No address yet, so listen to raw packets like a real DHCP client.
raw = socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(0x0800))
raw.bind(("pc0", 0x0800))
raw.settimeout(8)
head = struct.pack("!BBBBIHHIIII", 1, 1, 6, 0, 0x1234, 0, 0x8000, 0, 0, 0, 0)
mac = bytes.fromhex("020000000001").ljust(16, b"\0")
pkt = head + mac + bytes(192) + bytes.fromhex("63825363") + b"\x35\x01\x01\xff"
s.sendto(pkt.ljust(300, b"\0"), ("255.255.255.255", 67))
try:
    while True:
        data = raw.recv(1500)
        ihl = (data[0] & 15) * 4
        if data[9] == 17 and data[ihl:ihl + 4] == struct.pack("!HH", 67, 68):
            print(socket.inet_ntoa(data[ihl + 24:ihl + 28]))
            break
except TimeoutError:
    print("nothing")
PYEOF
)"
ok "a student PC is offered an address (got: $offer)" "[[ '$offer' == 192.168.10.* ]]"
kill -TERM $pid; wait $pid 2>/dev/null
ok "stopping removes the address" "! ip addr show sw0 | grep -q 192.168.10.1"
ok "stopping restores the old address" "ip addr show sw0 | grep -q 10.5.5.5/24"
sleep 0.5
ok "stopping ends the address server" "! pgrep -x dnsmasq >/dev/null"
[[ $fail == 0 ]] || cat out.log storage/dnsmasq.log 2>/dev/null
kill $pc "$(cat sleeper)" 2>/dev/null
rm -rf "$work"
exit $fail
