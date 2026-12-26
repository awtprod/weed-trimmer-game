# Models

Builds every file in `public/models/` from CC BY vehicles and Microsoft Rocketbox people (MIT, notice in `public/LICENSES.txt`). Authors and links are in `src/ui/credits.ts`; keep that list in step with what ships.

Work folder (not in git): `$WORK/game-art`, where `WORK` comes from `tools/local.env`, holds the venv (`bpy` 5.2, no Blender install needed), the downloaded originals in `dl/glb` and the raw exports in `glb`.

    cd $WORK/game-art
    A=/path/to/this/repo/tools/art
    venv/bin/python $A/vehicles.py dl/glb glb [name…]   # traffic
    venv/bin/python $A/hero.py dl/glb glb               # the Denominator
    venv/bin/python $A/cow.py …   # see the top of the file
    venv/bin/python $A/people.py dl/rocketbox/get glb [name…]        # Weed, the driver and 16 bystanders
    venv/bin/python $A/clips.py dl/rocketbox/get public/models/clips.bin   # motion capture for all of them
    $A/pack.sh glb gt/node_modules/.bin/gltf-transform  # compress into public/models
    node $A/mend.mjs gt/node_modules --write $A/../../public/models/{hero,sedan,sedan2,wagon,pickup,pickup2,suv,van,police,tractor,semi}.glb   # paint for slivers the bake left black; without --write it only counts them

Vertex colour is data, not colour. Traffic: red = paint, green = head lamp, blue = tail lamp. Truck armour: red = paint, green = trim, alpha = baked shade. Weed and the driver: baked shade. Their normal maps, and the bystanders', keep shine in the blue channel; the shader works out the third axis.

`dl/rocketbox/get` is a copy of the `Assets` folders named in `people.py` and `clips.py` from github.com/microsoft/Microsoft-Rocketbox. All the men share one skeleton and all the women another, so any clip plays on anyone.

## Trees and surfaces

    node $A/trees.mjs ez/package public/models/trees.bin          # broadleaf trees from EZ-Tree (npm pack @dgreenheck/ez-tree), pines and shrubs grown by the script itself; two detail levels each
    venv/bin/python $A/sprays.py …                                # leafy twigs and grass clumps, rendered from photographed leaves; see the top of the file
    venv/bin/python -I $A/atlas.py …                              # packs those into public/tex/twigs, twigs_n and blades
    venv/bin/python -I $A/surfaces.py tex/src public/tex           # ambientCG 1K-JPG folders, one per asset id listed in the script

Surface colour is a multiplier around 1, so any paint colour works over it. The `_n` file stacks normal x, normal y, roughness and height as one grey strip.
