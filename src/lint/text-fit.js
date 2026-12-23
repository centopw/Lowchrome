import { sourceFindings } from './shared.js';

export function sourceTextFit(native) {
  return sourceFindings('text-fit', native.filter(({ property }) => property === 'wrapping-text'),
    count => `${count} ${count === 1 ? 'text' : 'texts'} can wrap inside a fixed height`,
    () => 'A long value or a narrow window pushes the second line out of the row');
}
