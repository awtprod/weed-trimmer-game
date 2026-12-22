# Models

Builds every file in `public/models/` from CC BY vehicles and CC0 MakeHuman people. Authors and links are in `src/ui/credits.ts`; keep that list in step with what ships.

Work folder (not in git): `/path/to/work/game-art` holds the venv (`bpy` 5.2, no Blender install needed), the downloaded originals in `dl/glb` and the raw exports in `glb`.

    cd /path/to/work/game-art
    export BLENDER_USER_RESOURCES=$PWD/mpfb_home     # people only: MPFB and its asset packs
    A=/path/to/repo/tools/art
    venv/bin/python $A/vehicles.py dl/glb glb [name…]   # traffic
    venv/bin/python $A/hero.py dl/glb glb               # the Denominator
    venv/bin/python $A/cow.py …  ;  venv/bin/python $A/people.py …   # see the top of each file
    $A/pack.sh glb gt/node_modules/.bin/gltf-transform  # compress into public/models

Vertex colour is data, not colour. Traffic: red = paint, green = head lamp, blue = tail lamp. Truck armour: red = paint, green = trim, alpha = baked shade.
