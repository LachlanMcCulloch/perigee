#!/bin/sh
set -eu
container=$(docker run -d --rm -e BOOTSTRAP_TOKEN=synthetic "${1:-perigee:local}")
trap 'docker stop "$container" >/dev/null || true' EXIT
for expected in 201 409; do
  docker exec -e EXPECTED=$expected "$container" node --input-type=module -e '
    import {setTimeout as wait} from "node:timers/promises"
    if(process.getuid()===0) throw Error("root")
    const root="http://127.0.0.1:3000"
    for(let i=0;i<40;i++){
      try { if((await fetch(root+"/health")).ok) break } catch {}
      await wait(250)
    }
    if(!(await (await fetch(root)).text()).includes("Perigee")) throw Error("shell")
    const response=await fetch(root+"/api/v1/setup",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({username:"synthetic",password:"synthetic fixture",bootstrapToken:"synthetic"})})
    console.log("setup",response.status)
    if(response.status!==Number(process.env.EXPECTED)) process.exit(1)'
  if [ "$expected" = 201 ]; then docker restart "$container" >/dev/null; fi
done
