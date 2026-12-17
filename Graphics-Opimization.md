**Rendering Optimization for a 2D RTS in Phaser 4 (1,600+ Sprites, Effects, and Projectiles)**

[Phaser 4](https://phaser.io/news/2026/04/phaser-4-renderer-faster-cleaner-and-built-for-modern-games) introduces specialized WebGL tools that are ideal for an 800 vs. 800 unit scale. Instead of bottlenecking the JavaScript thread by updating 1,600 standard `Phaser.GameObjects.Sprite` instances, you can offload the heavy lifting directly to the GPU.

---

1. Use `SpriteGPULayer` for Units and Projectiles

The standout feature in Phaser 4 for massive scenes is [SpriteGPULayer](https://phaser.io/news/2026/05/phaser4-spritegpulayer-performance). It lets you render tens of thousands of sprites in a **single Draw Call**.

- **Ditch standard `Sprite` objects:** Avoid creating 1,600 instances of `this.add.sprite()`. Each regular sprite consumes significant JS memory and requires traversal through the `DisplayList` and `UpdateList` every frame.

- **Direct GPU buffer:** Create a single `SpriteGPULayer` per faction or unit type. Each unit in the layer takes up only 168 bytes of memory, and updating its position or animation frame simply writes to a flat buffer without allocating extra JS objects (zero Garbage Collector overhead).

- **GPU-side animations:** `SpriteGPULayer` handles frame-by-frame animation, smooth movement (easing functions), rotation, scaling, and tinting directly in the shader. You assign a velocity vector and animation speed to a unit, and the GPU moves it and cycles its frames between simulation ticks.
  
2. Render the Map Using `TilemapGPULayer`

In a traditional renderer, a large tile-based map consumes a noticeable portion of your frame budget.

- **Single-quad rendering:** Enable the `gpu` flag (using `TilemapGPULayer`) when creating map layers via `Tilemap.createLayer()`.

- **Fixed rendering cost:** The entire map layer (up to 4096×4096 tiles) is rendered as a single quad through a shader with zero tile seams and minimal CPU load.
3. Texture Atlases and `SpriteGPULayer` Constraints
   

To keep batch rendering running at peak speed in Phaser 4, structure your visual assets carefully:

- **One texture per layer:** `SpriteGPULayer` operates on a single base texture (atlas). Pack all unit animation frames (walking, attacking, dying) into one large atlas (e.g., `2048x2048` or `4096x4096`).

- **Power-of-Two dimensions:** For pixel art and proper mipmapping, keep atlas dimensions as powers of two (`1024`, `2048`, `4096`) and set `pixelArt: true` (or `mipmapFilter: 'NEAREST'`) in your game config to prevent blurring and edge bleeding.
  
4. Use `Blitter` for Static Elements

For elements that do not need the complex GPU animations of `SpriteGPULayer` (such as trees, resource nodes, static fortifications, or simple markers), use `Phaser.GameObjects.Blitter`.

- **Minimal overhead:** Objects inside a `Blitter` (called `Bob`s) lack physics, input interactivity, and complex transform matrices—they simply copy a texture frame from an atlas to `(X, Y)` coordinates in a single batch.
  
5. Bake Corpses and Battle Scars into a `DynamicTexture` / `RenderTexture`

After an 800 vs. 800 clash, hundreds of fallen units, craters, and blood splatters will remain on the ground. Keeping them as active entries in a `SpriteGPULayer` or on the scene is inefficient.

- **Bake into a background layer:** Place a single large `RenderTexture` (or `DynamicTexture`) over the map. Once a unit dies, draw its final frame onto this texture once using `rt.draw()` and free its slot in the `SpriteGPULayer` for newly spawned units.
  
6. Health Bars (HP Bars)

Attaching an individual `Graphics` object for a health bar to each of the 1,600 units will immediately tank your frame rate.

- **Dedicated instance layer:** Place the HP bar graphic into a separate `SpriteGPULayer` (or inside your shared atlas).
- **Render on demand:** Display health bars only for selected units or those with `HP < MaxHP`, scaling the bar sprite along the `X` axis directly in the GPU buffer.
- **Frustum culling:** When syncing data from your simulation to `SpriteGPULayer`, check against the camera bounds (`camera.worldView`)—if a unit is off-screen, skip updating its visual parameters in the buffer.

Would you like to see a **TypeScript/JavaScript code example** showing how to initialize and update a `SpriteGPULayer` for a unit array, or how to implement **unit selection outlines** efficiently in Phaser 4?


7. Layer Ordering Without `setDepth()` Overhead

Calling `setDepth()` dynamically across hundreds of game objects forces Phaser to flag the scene's `DisplayList` as dirty and re-sort it on the CPU.

- **Fixed Rendering Order:** Rely on creation order or dedicated `Phaser.GameObjects.Layer` containers to lock in your render pipeline:
  1. Terrain (`TilemapGPULayer`)
  2. Baked corpses & craters (`RenderTexture`)
  3. Ground units (`SpriteGPULayer`)
  4. Projectiles & aerial units (`SpriteGPULayer`)
  5. Health bars (`SpriteGPULayer`)
- **Zero Runtime Sorting:** Because each category lives in its own dedicated GPU layer added in strict sequence, Phaser renders everything in the exact right order with zero CPU sorting overhead.
