import { subscribeToBrowserResume } from '@/lib/browser.utils';
import { anchoredQueryKey } from '@/lib/query.utils';
import {
  type FeedItemRes,
  type FeedPageRes,
  type FeedQuery,
} from '@/types/channel.types';
import {
  hashKey,
  type QueryKey,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';

interface FeedCursorParams {
  before?: string;
  after?: string;
  around?: string;
}

interface Options {
  enabled: boolean;
  pageSize: number;
  queryKey: QueryKey;
  anchorId?: string;
  fetchPage: (cursor: FeedCursorParams, limit: number) => Promise<FeedPageRes>;
}

// Catch-up pages fetched on resume before falling back to a full refetch
const MAX_SYNC_PAGES = 20;

const feedItemKey = (item: FeedItemRes) => `${item.type}:${item.id}`;

export const feedQueryKeyFor = anchoredQueryKey;

const sortNewestFirst = (left: FeedItemRes, right: FeedItemRes) =>
  new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime() ||
  right.id.localeCompare(left.id);

export const useFeedQuery = ({
  enabled,
  pageSize,
  queryKey: baseQueryKey,
  anchorId,
  fetchPage,
}: Options) => {
  const [syncedNewerHashes, setSyncedNewerHashes] = useState(
    () => new Set<string>(),
  );
  const [newerSyncRequest, setNewerSyncRequest] = useState(0);
  const [isSyncingNewer, setIsSyncingNewer] = useState(false);

  const queryClient = useQueryClient();

  const queryKey = useMemo(
    () => feedQueryKeyFor(baseQueryKey, anchorId),
    [baseQueryKey, anchorId],
  );
  const queryHash = hashKey(queryKey);
  const hadCachedData = useMemo(
    () => !!queryClient.getQueryData<FeedQuery>(queryKey),
    [queryClient, queryKey],
  );
  const syncedQueryHashes = useRef(new Set<string>());

  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      fetchPage(pageParam ?? (anchorId ? { around: anchorId } : {}), pageSize),
    getNextPageParam: (lastPage): FeedCursorParams | undefined =>
      lastPage.hasMore && lastPage.nextCursor
        ? { before: lastPage.nextCursor }
        : undefined,
    getPreviousPageParam: (firstPage): FeedCursorParams | undefined =>
      firstPage.hasMoreNewer && firstPage.startCursor
        ? { after: firstPage.startCursor }
        : undefined,
    initialPageParam: null as FeedCursorParams | null,
    enabled,
    staleTime: Infinity,
  });

  const syncNewerItems = useEffectEvent(async () => {
    const cachedFeed = queryClient.getQueryData<FeedQuery>(queryKey);
    const newestCursor = cachedFeed?.pages[0]?.startCursor;
    if (!cachedFeed || !newestCursor) {
      await query.refetch();
      return;
    }

    const newItems: FeedItemRes[] = [];
    let latestCursor = newestCursor;
    let caughtUp = false;

    // Bounded instead of `while (hasMoreNewer)`, which never ended if the
    // server kept reporting newer pages or handed back the same cursor
    for (let pageCount = 0; pageCount < MAX_SYNC_PAGES; pageCount++) {
      const page = await fetchPage({ after: latestCursor }, pageSize);
      newItems.push(...page.feed);
      if (!page.startCursor) {
        caughtUp = true;
        break;
      }
      if (page.startCursor === latestCursor) break;
      latestCursor = page.startCursor;
      if (!page.hasMoreNewer) {
        caughtUp = true;
        break;
      }
    }

    // Too far behind to patch in place, or the cursor stalled
    if (!caughtUp) {
      await query.refetch();
      return;
    }

    if (newItems.length === 0) return;

    queryClient.setQueryData<FeedQuery>(queryKey, (currentFeed) => {
      if (!currentFeed?.pages[0]) return currentFeed;

      const firstPage = currentFeed.pages[0];
      const mergedItems = [...newItems, ...firstPage.feed];
      const uniqueItems = [
        ...new Map(
          mergedItems.map((item) => [feedItemKey(item), item]),
        ).values(),
      ].sort(sortNewestFirst);

      return {
        ...currentFeed,
        pages: [
          { ...firstPage, feed: uniqueItems, startCursor: latestCursor },
          ...currentFeed.pages.slice(1),
        ],
      };
    });
  });

  const shouldSyncNewer = enabled && !anchorId && hadCachedData;

  useEffect(() => {
    if (!shouldSyncNewer || syncedQueryHashes.current.has(queryHash)) {
      return;
    }
    syncedQueryHashes.current.add(queryHash);
    void syncNewerItems().finally(() =>
      setSyncedNewerHashes((hashes) => new Set(hashes).add(queryHash)),
    );
  }, [shouldSyncNewer, queryHash]);

  const requestNewerSync = useCallback(() => {
    setIsSyncingNewer(true);
    setNewerSyncRequest((count) => count + 1);
  }, []);

  useEffect(() => {
    if (!newerSyncRequest) {
      return;
    }
    void syncNewerItems().finally(() => setIsSyncingNewer(false));
  }, [newerSyncRequest]);

  const refetchFeed = query.refetch;

  // Replies update existing items, so refresh loaded pages on browser resume
  useEffect(() => {
    if (!enabled) {
      return;
    }
    return subscribeToBrowserResume(() => void refetchFeed());
  }, [enabled, refetchFeed]);

  const feed = useMemo(
    () => query.data?.pages.flatMap((page) => page.feed) || [],
    [query.data?.pages],
  );

  const isCatchingUp =
    isSyncingNewer || (shouldSyncNewer && !syncedNewerHashes.has(queryHash));

  return {
    ...query,
    feed,
    queryKey,
    isAnchored: !!anchorId,
    isCatchingUp,
    requestNewerSync,
  };
};
