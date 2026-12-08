import { getTeamSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { distanceMeters } from "@/lib/geo";
import { boardSetLabel } from "@/lib/board-sets";
import { photoRevision } from "@/lib/landmark-image-url";
import {
  effectiveRent,
  hotelCost,
  teamOwnsFullColorSet,
} from "@/lib/monopoly-rules";
import { updateTeamLocation } from "@/lib/team-location";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const session = await getTeamSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const lat = searchParams.get("lat");
  const lng = searchParams.get("lng");

  const game = await prisma.game.findUnique({ where: { id: session.gameId } });
  if (!game) {
    return NextResponse.json({ error: "Session invalid" }, { status: 401 });
  }

  const [team, locations, ownerships, recentVisits, completedCheckIns, passedVisits, chanceRows] =
    await Promise.all([
    prisma.team.findUnique({ where: { id: session.teamId } }),
    prisma.location.findMany({
      where: { boardSet: game.boardSet },
      orderBy: { boardOrder: "asc" },
    }),
    prisma.propertyOwnership.findMany({
      where: { gameId: session.gameId },
    }),
    prisma.visit.findMany({
      where: { gameId: session.gameId, teamId: session.teamId },
      include: { location: true },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    prisma.visit.findMany({
      where: {
        gameId: session.gameId,
        teamId: session.teamId,
        visitType: { in: ["PURCHASE", "RENT"] },
      },
      select: { locationId: true, visitType: true, amount: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.visit.findMany({
      where: { gameId: session.gameId, teamId: session.teamId, visitType: "PASS" },
      select: { locationId: true },
    }),
    prisma.chanceCard.findMany({
      where: { gameId: session.gameId },
      orderBy: { createdAt: "desc" },
      include: { submissions: { where: { teamId: session.teamId } } },
    }),
  ]);

  const completedLocationIds = new Set(completedCheckIns.map((v) => v.locationId));
  const passedLocationIds = new Set(passedVisits.map((v) => v.locationId));
  const paidByLocation = new Map(
    completedCheckIns.map((v) => [v.locationId, { type: v.visitType, amount: v.amount }]),
  );

  if (!team) {
    return NextResponse.json({ error: "Session invalid" }, { status: 401 });
  }

  if (lat != null && lng != null) {
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (!Number.isNaN(latitude) && !Number.isNaN(longitude)) {
      await updateTeamLocation(session.teamId, latitude, longitude);
    }
  }

  const ownershipByLocation = new Map(ownerships.map((o) => [o.locationId, o]));

  const userLat = lat ? Number(lat) : null;
  const userLng = lng ? Number(lng) : null;

  const locationStates = locations.map((loc) => {
    const own = ownershipByLocation.get(loc.id);
    const ownedByYou = own?.teamId === team.id;
    const ownedByOther = !!own && !ownedByYou;

    let distanceM: number | null = null;
    let inRange = false;
    if (userLat != null && userLng != null && !Number.isNaN(userLat) && !Number.isNaN(userLng)) {
      distanceM = Math.round(distanceMeters(userLat, userLng, loc.latitude, loc.longitude));
      inRange = distanceM <= game.geofenceRadiusM;
    }

    const rentDue = own ? effectiveRent(loc, own) : loc.rent;
    const hasHotel = ownedByYou && !!own?.hasHotel;
    const fullColorSet =
      ownedByYou &&
      teamOwnsFullColorSet({
        teamId: team.id,
        colorGroup: loc.colorGroup,
        locations,
        ownerships,
      });
    const canBuyHotel =
      game.status === "ACTIVE" && ownedByYou && fullColorSet && !own?.hasHotel;

    const alreadyCompleted = completedLocationIds.has(loc.id);

    // What this team did here, for the property list. Owned beats rented beats passed,
    // because a team can pass first and come back to buy or pay rent.
    const paid = paidByLocation.get(loc.id);
    let visitStatus: "bought" | "rented" | "passed" | "none" = "none";
    let visitAmount: number | null = null;
    if (ownedByYou) {
      visitStatus = "bought";
      visitAmount = paid?.type === "PURCHASE" ? paid.amount : null;
    } else if (paid?.type === "RENT") {
      visitStatus = "rented";
      visitAmount = paid.amount;
    } else if (passedLocationIds.has(loc.id)) {
      visitStatus = "passed";
    }

    let action: "checkin" | "none" = "none";
    if (game.status === "ACTIVE" && inRange && !alreadyCompleted && !ownedByYou) {
      action = "checkin";
    }

    return {
      id: loc.id,
      name: loc.name,
      colorGroup: loc.colorGroup,
      price: loc.price,
      rent: loc.rent,
      rentDue,
      latitude: loc.latitude,
      longitude: loc.longitude,
      boardOrder: loc.boardOrder,
      photoRev: photoRevision(loc.landmarkImageUrl),
      /** From this team's perspective only — rivals' ownership is hidden. */
      possession: ownedByYou ? ("owned" as const) : ("unowned" as const),
      ownedByYou,
      hasHotel,
      hotelCost: hotelCost(loc),
      canBuyHotel,
      distanceM,
      inRange,
      action,
      alreadyCompleted,
      passedBefore: passedLocationIds.has(loc.id),
      visitStatus,
      visitAmount,
      /** For server-side logic only; never show rival names in UI */
      _rivalOccupied: ownedByOther,
    };
  });

  const ownedProperties = locationStates
    .filter((loc) => loc.ownedByYou)
    .map((loc) => {
      const own = ownershipByLocation.get(loc.id)!;
      const fullSet = teamOwnsFullColorSet({
        teamId: team.id,
        colorGroup: loc.colorGroup,
        locations,
        ownerships,
      });
      return {
        id: loc.id,
        name: loc.name,
        colorGroup: loc.colorGroup,
        price: loc.price,
        rent: loc.rent,
        rentDue: effectiveRent(loc, own),
        hasHotel: own.hasHotel,
        canBuyHotel:
          game.status === "ACTIVE" && fullSet && !own.hasHotel,
        hotelCost: hotelCost(loc),
        selfiePath: own.selfiePath,
        latitude: loc.latitude,
        longitude: loc.longitude,
      };
    });

  const sanitizedLocations = locationStates.map(
    ({ _rivalOccupied: _, ...rest }) => rest,
  );

  const chanceNow = Date.now();
  const chanceCards = chanceRows.flatMap((card) => {
    const submission = card.submissions[0] ?? null;
    const open = card.deadlineAt.getTime() > chanceNow;
    const recentlyReviewed =
      submission?.reviewedAt != null &&
      chanceNow - submission.reviewedAt.getTime() < 30 * 60 * 1000;
    const waiting = submission?.status === "PENDING";
    if (!open && !waiting && !recentlyReviewed) return [];
    return [
      {
        id: card.id,
        activity: card.activity,
        reward: card.reward,
        deadlineAt: card.deadlineAt.toISOString(),
        submission: submission ? { status: submission.status } : null,
      },
    ];
  });

  return NextResponse.json({
    game: {
      name: game.name,
      status: game.status,
      geofenceRadiusM: game.geofenceRadiusM,
      showTeamMap: game.showTeamMap,
      testMode: game.testMode,
      boardSet: game.boardSet,
      boardSetLabel: boardSetLabel(game.boardSet),
    },
    team: {
      id: team.id,
      name: team.name,
      leaderName: team.leaderName,
      balance: team.balance,
    },
    locations: sanitizedLocations,
    ownedProperties,
    recentVisits,
    chanceCards,
  });
}
