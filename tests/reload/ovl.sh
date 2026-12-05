# usage: ovl.sh name "t1,t2,..."  -> overlays our render on the reference at the same times (tile 4 wide, 480x270)
S="D:/Owl/footage/tests/reload"; OUT="${OUT:-$S/out}"; mkdir -p "$OUT"; V="D:/Download/hitomi_downloader_GUI_test/hitomi_downloaded_youtube/[Gangging Theft Auto] ALL Handguns in BODYCAM - Every Pistol Showcased (Hx3tGOe3ITI).mp4"
name=$1; T=$2
(cd /d/Owl/footage/tests && KEEP=1 TIMES=$T timeout 500 node $S/full.mjs ../footage_04_bodycam_horror_fps.html $OUT/$name.png empty ${3:-1} $4 >/dev/null 2>&1)
cd "$OUT"; cp $S/arial.ttf . 2>/dev/null; i=0; list=""
for t in ${T//,/ }; do a=$(node -e "console.log((27.28+$t).toFixed(3))")
  ffmpeg -v error -y -ss $a -i "$V" -frames:v 1 -vf scale=960:540 ref_tmp.png
  ffmpeg -v error -y -i ref_tmp.png -i ${name}_$i.png -filter_complex "[1]colorkey=0x6a6f72:0.06:0.0,colorchannelmixer=rr=0.2:gg=1.2:bb=0.2:aa=0.6[g];[0][g]overlay,scale=480:270,drawtext=fontfile=arial.ttf:text='$t':x=4:y=4:fontsize=20:fontcolor=yellow:box=1:boxcolor=black" o_$i.png
  list="$list -i o_$i.png"; i=$((i+1)); done
n=$i; cols=4; rows=$(( (n+cols-1)/cols ))
lay=$(node -e "const a=[];for(let i=0;i<$n;i++)a.push((i%$cols)*480+'_'+Math.floor(i/$cols)*270);console.log(a.join('|'))")
ffmpeg -v error -y $list -filter_complex "xstack=inputs=$n:layout=$lay:fill=black" ${name}_ovl.png && echo ok
