import prisma from '../lib/prisma';
import { normalizeHexColor, pickAvailableBadgeColor } from '../utils/userColorUtils';

export const ensureUserBadgeColor = async (userId: number, currentBadgeColor?: string | null): Promise<string> => {
  const existingNormalized = normalizeHexColor(currentBadgeColor);
  if (existingNormalized) {
    return existingNormalized;
  }

  const users = await prisma.user.findMany({
    select: { id: true, badgeColor: true },
    orderBy: { id: 'asc' }
  });

  const targetUser = users.find((u: any) => u.id === userId);
  const alreadySaved = normalizeHexColor(targetUser?.badgeColor);
  if (alreadySaved) {
    return alreadySaved;
  }

  const usedColors = users
    .filter((u: any) => u.id !== userId)
    .map((u: any) => u.badgeColor);

  const assignedColor = pickAvailableBadgeColor(usedColors, userId);

  await prisma.user.update({
    where: { id: userId },
    data: { badgeColor: assignedColor }
  });

  return assignedColor;
};

export const ensureAllUsersHaveBadgeColors = async (): Promise<void> => {
  const users = await prisma.user.findMany({
    select: { id: true, badgeColor: true },
    orderBy: { id: 'asc' }
  });

  const usedColors = new Set<string>();
  for (const u of users) {
    const normalized = normalizeHexColor(u.badgeColor);
    if (normalized) usedColors.add(normalized);
  }

  for (const u of users) {
    if (!normalizeHexColor(u.badgeColor)) {
      const assignedColor = pickAvailableBadgeColor(usedColors, u.id);
      usedColors.add(assignedColor.toLowerCase());
      await prisma.user.update({
        where: { id: u.id },
        data: { badgeColor: assignedColor }
      });
    }
  }
};
