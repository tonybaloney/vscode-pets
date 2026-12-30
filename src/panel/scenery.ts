import { PetSize } from '../common/types';

// A picture between the background and the pets. Distances are in pixels of the
// unscaled artwork, which is 342x200.
export interface SceneryLayer {
    image: string;
    // Has separate pictures for dark and light color themes
    themed?: boolean;
    // Moves to the right without end, hidden while effects are disabled.
    // `x` must be the width of the picture.
    scroll?: { x: number; seconds: number };
    // Drifts from side to side, stands still while effects are disabled
    sway?: { x: number; seconds: number };
}

function artworkScale(petSize: PetSize): number {
    switch (petSize) {
        case PetSize.small:
            return 2;
        case PetSize.medium:
            return 2.5;
        case PetSize.large:
            return 4;
        case PetSize.nano:
        default:
            return 1.5;
    }
}

// CSS moves the layers, so motion is as smooth as the display allows
export function renderScenery(
    container: HTMLElement,
    layers: SceneryLayer[],
    imageUrl: (layer: SceneryLayer) => string,
    petSize: PetSize,
): void {
    const scale = artworkScale(petSize);
    const elements = layers.map((layer) => {
        const el = document.createElement('div');
        el.className = 'scenery';
        el.style.backgroundImage = imageUrl(layer);
        const motion = layer.scroll ?? layer.sway;
        if (motion) {
            el.classList.add(layer.scroll ? 'scenery-scroll' : 'scenery-sway');
            el.style.setProperty('--scenery-x', `${motion.x * scale}px`);
            el.style.setProperty('--scenery-seconds', `${motion.seconds}s`);
        }
        return el;
    });
    container.replaceChildren(...elements);
}
