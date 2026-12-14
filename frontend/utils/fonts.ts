import { Dimensions, PixelRatio } from 'react-native';

const BASE_WIDTH = 375;
const MIN_SCALE = 0.90;
const MAX_SCALE = 1.15;

/** Responsive font size in logical pixels. Native Text handles accessibility scaling. */
export function rf(size: number): number {
    const { width } = Dimensions.get('window');
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, width / BASE_WIDTH));
    return PixelRatio.roundToNearestPixel(size * scale);
}