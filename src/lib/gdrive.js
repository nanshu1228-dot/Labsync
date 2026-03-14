// Steel Lab — Google Drive utilities (thumbnails only)
// Upload is now handled server-side via Service Account + R2

export function getDriveThumbnail(driveLink) {
  if (!driveLink) return null;
  const match = driveLink.match(/\/d\/([^\/]+)/);
  if (!match) return null;
  return `https://lh3.googleusercontent.com/d/${match[1]}=w200`;
}
