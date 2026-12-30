import { ColorThemeKind, PetSize, Theme } from '../common/types';
import { Effect } from './effects/effect';
import { SnowEffect } from './effects/snow';
import { StarEffect } from './effects/stars';
import { LeafEffect } from './effects/leaves';
import { SceneryLayer } from './scenery';

function normalizeColorThemeKind(kind: ColorThemeKind): 'dark' | 'light' {
    switch (kind) {
        case ColorThemeKind.light:
            return 'light';
        case ColorThemeKind.dark:
            return 'dark';
        case ColorThemeKind.highContrast:
            return 'dark';
        case ColorThemeKind.highContrastLight:
            return 'light';
        default:
            return 'light';
    }
}

interface AbstractThemeInfo {
    name: string;
    description: string;
    backgroundRepeat?: string;
    effect?: Effect;

    floor(size: PetSize): number;
    backgroundImageUrl(
        basePetUri: string,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string;
    foregroundImageUrl(
        basePetUri: string,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string;
    layerImageUrl(
        basePetUri: string,
        layer: SceneryLayer,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string;
}

export class ThemeInfo implements AbstractThemeInfo {
    name: string = '';
    description: string = '';
    backgroundRepeat?: string;
    effect?: Effect = undefined;
    layers?: SceneryLayer[];

    // eslint-disable-next-line no-unused-vars
    floor(size: PetSize): number {
        return 0;
    }
    backgroundImageUrl(
        basePetUri: string,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string {
        var _themeKind = normalizeColorThemeKind(themeKind);
        return `url('${basePetUri}/backgrounds/${this.name}/background-${_themeKind}-${petSize}.png')`;
    }
    foregroundImageUrl(
        basePetUri: string,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string {
        var _themeKind = normalizeColorThemeKind(themeKind);
        return `url('${basePetUri}/backgrounds/${this.name}/foreground-${_themeKind}-${petSize}.png')`;
    }
    layerImageUrl(
        basePetUri: string,
        layer: SceneryLayer,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string {
        const kind = layer.themed
            ? `-${normalizeColorThemeKind(themeKind)}`
            : '';
        return `url('${basePetUri}/backgrounds/${this.name}/${layer.image}${kind}-${petSize}.png')`;
    }
}

class ForestThemeInfo extends ThemeInfo {
    name = 'forest';
    description = 'A forest theme';
    effect = new StarEffect();

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 30;
            case PetSize.medium:
                return 40;
            case PetSize.large:
                return 65;
            case PetSize.nano:
            default:
                return 23;
        }
    }
}

class CastleThemeInfo extends ThemeInfo {
    name = 'castle';
    description = 'A castle theme';

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 60;
            case PetSize.medium:
                return 80;
            case PetSize.large:
                return 120;
            case PetSize.nano:
            default:
                return 45;
        }
    }
}

class BeachThemeInfo extends ThemeInfo {
    name = 'beach';
    description = 'A beach theme';
    effect = new StarEffect();

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 60;
            case PetSize.medium:
                return 80;
            case PetSize.large:
                return 120;
            case PetSize.nano:
            default:
                return 45;
        }
    }
}

class WinterThemeInfo extends ThemeInfo {
    name = 'winter';
    description = 'A winter theme';
    effect = new SnowEffect();

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 20;
            case PetSize.medium:
                return 30;
            case PetSize.large:
                return 45;
            case PetSize.nano:
            default:
                return 18;
        }
    }
}

class AutumnThemeInfo extends ThemeInfo {
    name = 'autumn';
    description = 'An autumn theme';
    effect = new LeafEffect();

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 9;
            case PetSize.medium:
                return 15;
            case PetSize.large:
                return 20;
            case PetSize.nano:
            default:
                return 7;
        }
    }
}

class LibraryThemeInfo extends ThemeInfo {
    name = 'library';
    description = 'A cozy library theme';

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 22;
            case PetSize.medium:
                return 32;
            case PetSize.large:
                return 44;
            case PetSize.nano:
            default:
                return 16;
        }
    }
}

class BarnThemeInfo extends ThemeInfo {
    name = 'barn';
    description = 'A red barn with a white fenced pasture';
    backgroundRepeat = 'no-repeat, repeat-x';

    backgroundImageUrl(
        basePetUri: string,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string {
        const color = normalizeColorThemeKind(themeKind);
        return `${super.backgroundImageUrl(basePetUri, themeKind, petSize)}, url('${basePetUri}/backgrounds/${this.name}/pasture-background-${color}-${petSize}.png')`;
    }

    foregroundImageUrl(
        basePetUri: string,
        themeKind: ColorThemeKind,
        petSize: PetSize,
    ): string {
        const color = normalizeColorThemeKind(themeKind);
        return `${super.foregroundImageUrl(basePetUri, themeKind, petSize)}, url('${basePetUri}/backgrounds/${this.name}/pasture-foreground-${color}-${petSize}.png')`;
    }

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 22;
            case PetSize.medium:
                return 32;
            case PetSize.large:
                return 44;
            case PetSize.nano:
            default:
                return 16;
        }
    }
}

class FjordThemeInfo extends ThemeInfo {
    name = 'fjord';
    description = 'Snowy mountains, northern lights and a passing train';

    layers = [
        { image: 'aurora-1', sway: { x: 26, seconds: 19 } },
        { image: 'aurora-2', sway: { x: 34, seconds: 29 } },
        { image: 'aurora-3', sway: { x: 20, seconds: 13 } },
        { image: 'land', themed: true },
        // Three times as wide as the background, so trains are not too frequent
        { image: 'train', scroll: { x: 1026, seconds: 41 } },
    ];

    floor(size: PetSize): number {
        switch (size) {
            case PetSize.small:
                return 60;
            case PetSize.medium:
                return 75;
            case PetSize.large:
                return 120;
            case PetSize.nano:
            default:
                return 45;
        }
    }
}

// Map of theme name to theme info
export const THEMES: Record<Theme, ThemeInfo> = {
    none: {
        name: 'none',
        description: 'No theme',
        /* eslint-disable no-unused-vars */
        floor: (size: PetSize) => 0,
        backgroundImageUrl: (
            basePetUri: string,
            themeKind: ColorThemeKind,
            petSize: PetSize,
        ) => '',
        foregroundImageUrl: (
            basePetUri: string,
            themeKind: ColorThemeKind,
            petSize: PetSize,
        ) => '',
        /* eslint-enable no-unused-vars */
        layerImageUrl: () => '',
    },
    forest: new ForestThemeInfo(),
    castle: new CastleThemeInfo(),
    beach: new BeachThemeInfo(),
    winter: new WinterThemeInfo(),
    autumn: new AutumnThemeInfo(),
    library: new LibraryThemeInfo(),
    barn: new BarnThemeInfo(),
    fjord: new FjordThemeInfo(),
};
