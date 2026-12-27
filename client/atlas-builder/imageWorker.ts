import { createCanvas, loadImage } from "canvas";
import fs from "node:fs";
import Path from "node:path";
import sharp from "sharp";
import { atlasLogger, imageFolder, imagesCacheFolder, type ImgCache } from "./atlasBuilder.ts";
import { scaledSprites } from "./atlasDefs.ts";
import { detectEdges, type Edges } from "./detectEdges.ts";

const tmpCanvas = createCanvas(0, 0);
const tmpCtx = tmpCanvas.getContext("2d");

/**
 * Loads a sprite as a node-canvas image, sized by the SVG's own width/height.
 *
 * Older librsvg (e.g. the one node-canvas uses on the production box) can't decode the `data:`
 * URI of an embedded base64 raster and renders it fully transparent, which fails edge detection
 * ("Can't detect edges") and ships a blank sprite. SVGs that embed a raster are therefore
 * rasterized with sharp, which bundles its own modern librsvg, and node-canvas gets the resulting
 * PNG. Plain vector SVGs keep going straight through node-canvas.
 *
 * Don't decode the embedded raster directly: the game derives the sprite's size from this image,
 * so it must have the SVG's dimensions, not the raster's native resolution.
 */
async function loadSpriteImage(fullPath: string) {
    if (!fullPath.endsWith(".svg")) return loadImage(fullPath);

    const txt = fs.readFileSync(fullPath, "utf8");
    if (!/data:image\/(?:png|jpe?g);base64,/.test(txt)) {
        return loadImage(fullPath); // plain vector SVG — librsvg handles it fine
    }

    try {
        const png = await sharp(fullPath).png().toBuffer();
        return await loadImage(png);
    } catch {
        return loadImage(fullPath); // last resort: original (possibly-blank) behaviour
    }
}

async function renderImage(path: string, hash: string) {
    const pngFileName = Path.join(imagesCacheFolder, `${hash}.png`);

    const scale = scaledSprites[path] ?? 1;

    const fullPath = Path.join(imageFolder, path);
    const image = await loadSpriteImage(fullPath);
    tmpCanvas.width = Math.ceil(image.width * scale);
    tmpCanvas.height = Math.ceil(image.height * scale);

    tmpCtx.drawImage(image, 0, 0, tmpCanvas.width, tmpCanvas.height);

    let edges: Edges;

    try {
        edges = detectEdges(tmpCanvas, {
            tolerance: 0,
        });
    } catch (error) {
        atlasLogger.error(`Failed to detect edges for ${path}`, error);
        edges = {
            top: 0,
            bottom: 0,
            left: 0,
            right: 0,
        };
    }

    const buff = tmpCanvas.toBuffer("image/png");
    fs.writeFileSync(pngFileName, buff);

    return edges;
}

export interface ParentMsg {
    images: Array<{ path: string; hash: string }>;
}

process.on("message", async (data: ParentMsg) => {
    const images: ImgCache = {};

    for (const image of data.images) {
        const edges = await renderImage(image.path, image.hash);
        images[image.path] = {
            hash: image.hash,
            edges,
        };
    }

    process.send!(images);
});
