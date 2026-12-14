#!/bin/bash
# loadkeeper.sh <limit> <name>...: start the named waiting jobs (logs/wait-<name>.cmd) one by one,
# each when the 1-minute load average has been under <limit> for two readings a minute apart;
# stop the last one started when the load passes 30.
cd "$(dirname "$0")/../.."; lim=$1; shift; todo=("$@"); on=(); low=0; high=0
while true; do
  l=$(sysctl -n vm.loadavg | awk '{print int($2)}')
  if (( l < lim )); then low=$((low+1)); else low=0; fi
  if (( l >= 28 )); then high=$((high+1)); else high=0; fi
  if (( low >= 3 && ${#todo[@]} > 0 )); then n=${todo[0]}; todo=("${todo[@]:1}"); bash "logs/wait-$n.cmd"; on+=("$n"); echo "$(date +%T) load $l start $n"; low=-1; fi
  if (( high >= 2 && ${#on[@]} > 0 )); then n=${on[${#on[@]}-1]}; unset "on[${#on[@]}-1]"; if ! grep -q 'SUPERVISOR DONE' "logs/sup-$n.log" || [ "$(tail -1 logs/sup-$n.log | cut -c1-10)" != SUPERVISOR ]; then scripts/debug/stopjob.sh "$n"; todo=("$n" "${todo[@]}"); fi; echo "$(date +%T) load $l stop $n"; high=0; fi
  sleep 60
done
