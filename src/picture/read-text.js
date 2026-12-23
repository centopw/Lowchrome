// Runs in macOS's own script host (osascript -l JavaScript), not in Node.
// Prints the text lines of a picture with their boxes in picture pixels.
ObjC.import('AppKit');
ObjC.import('Vision');

function run([path]) {
  const data = $.NSData.dataWithContentsOfFile(path);
  const picture = data.isNil() ? null : $.NSBitmapImageRep.imageRepWithData(data);
  if (!picture || picture.isNil()) return JSON.stringify({ error: 'not a readable picture' });
  const width = Number(picture.pixelsWide);
  const height = Number(picture.pixelsHigh);
  const request = $.VNRecognizeTextRequest.alloc.init;
  request.recognitionLevel = 0; // accurate
  request.usesLanguageCorrection = false; // labels are often names and commands
  const handler = $.VNImageRequestHandler.alloc.initWithDataOptions(data, $());
  if (!handler.performRequestsError($([request]), null)) return JSON.stringify({ error: 'text recognition failed' });

  const lines = [];
  for (let index = 0; index < Number(request.results.count); index++) {
    const found = request.results.objectAtIndex(index);
    const best = found.topCandidates(1).objectAtIndex(0);
    const { origin, size } = found.boundingBox; // fractions, from the bottom left
    lines.push({
      text: ObjC.unwrap(best.string),
      confidence: Number(best.confidence),
      box: [origin.x * width, (1 - origin.y - size.height) * height, size.width * width, size.height * height],
    });
  }
  return JSON.stringify({ width, height, density: width / Number(picture.size.width), lines });
}
