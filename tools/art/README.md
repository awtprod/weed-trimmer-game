# Models

Builds every file in `public/models/` from CC BY vehicles and CC0 MakeHuman people. Authors and links are in `src/ui/credits.ts`; keep that list in step with what ships.

Work folder (not in git): `$WORK/game-art`, where `WORK` comes from `tools/local.env`, holds the venv (`bpy` 5.2, no Blender install needed), the downloaded originals in `dl/glb` and the raw exports in `glb`.

    cd $WORK/game-art
    export BLENDER_USER_RESOURCES=$PWD/mpfb_home     # people only: MPFB and its asset packs
    A=/path/to/this/repo/tools/art
    venv/bin/python $A/vehicles.py dl/glb glb [name…]   # traffic
    venv/bin/python $A/hero.py dl/glb glb               # the Denominator
    venv/bin/python $A/cow.py …  ;  venv/bin/python $A/people.py …   # see the top of each file
    $A/pack.sh glb gt/node_modules/.bin/gltf-transform  # compress into public/models

Vertex colour is data, not colour. Traffic: red = paint, green = head lamp, blue = tail lamp. Truck armour: red = paint, green = trim, alpha = baked shade.

## Trees and surfaces

    node $A/trees.mjs ez/package public/models/trees.bin          # EZ-Tree (npm pack @dgreenheck/ez-tree), two detail levels each
    venv/bin/python $A/sprays.py …                                # leafy twigs and grass clumps, rendered from photographed leaves; see the top of the file
    venv/bin/python -I $A/atlas.py …                              # packs those into public/tex/twigs, twigs_n and blades
    venv/bin/python -I $A/surfaces.py tex/src public/tex           # ambientCG 1K-JPG folders, one per asset id listed in the script

Surface colour is a multiplier around 1, so any paint colour works over it. The `_n` file stacks normal x, normal y, roughness and height as one grey strip.
