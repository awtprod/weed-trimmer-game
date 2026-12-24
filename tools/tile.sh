#!/bin/bash
# tile.sh out.jpg a.png b.png …  -> two across, 1000 px each
o=$1; shift; n=$#; a=(); f=""; l=""; for ((i=0;i<n;i++)); do a+=(-i "${@:$((i+1)):1}"); f+="[$i]scale=1000:-2[v$i];"; v+="[v$i]"; r=$((i/2)); y=0; for ((k=0;k<r;k++)); do y="$y+h0"; done; l+="${l:+|}$([ $((i%2)) = 0 ] && echo 0 || echo w0)_$y"; done
ffmpeg -v error -y "${a[@]}" -filter_complex "$f${v}xstack=inputs=$n:layout=$l" "$o"
