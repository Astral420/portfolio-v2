package spotify

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/Astral420/portfolio-v2/internal/database"
)

const (
	syncInterval        = 2 * time.Minute
	previewCheckEvery   = 7 * 24 * time.Hour
	previewFallbackTTL  = 15 * time.Minute
	previewExpiryBuffer = 60 // seconds subtracted from Deezer's signed hdnea=exp
	missingPreviewTTL   = 24 * time.Hour
	previewBatchSize    = 100
)

type PreviewFetcher interface {
	PreviewURL(ctx context.Context, isrc, trackName, artistName string) (string, error)
}

func StartSync(ctx context.Context, db *sql.DB, q *database.Queries, client *Client, previews PreviewFetcher, logger *slog.Logger) {
	if logger == nil {
		logger = slog.Default()
	}
	previewWake := make(chan struct{}, 1)
	wakePreviews := func() {
		select {
		case previewWake <- struct{}{}:
		default:
		}
	}

	// Background preview worker: backfills only unfetched tracks (expires_at = 0)
	// on startup and when woken by Spotify sync. Expired short-lived signed Deezer
	// URLs are refreshed lazily on demand when a user hovers/plays a track.
	go func() {
		runPreviews := func() {
			if err := refreshPreviews(ctx, q, previews, true, logger); err != nil {
				logger.Warn("deezer preview refresh failed", "err", err)
			}
		}

		runPreviews()

		ticker := time.NewTicker(previewCheckEvery)
		defer ticker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-previewWake:
				runPreviews()
			case <-ticker.C:
				runPreviews()
			}
		}
	}()

	go func() {
		runSync := func() time.Duration {
			if err := SyncRecentlyPlayed(ctx, db, q, client); err != nil {
				if errors.Is(err, ErrNotAuthorized) {
					return syncInterval
				}
				logger.Warn("spotify sync failed", "err", err)
				return retryDelay(err, syncInterval)
			}
			wakePreviews()
			return syncInterval
		}

		timer := time.NewTimer(runSync())
		defer timer.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				timer.Reset(runSync())
			}
		}
	}()
}

func SyncRecentlyPlayed(ctx context.Context, db *sql.DB, q *database.Queries, client *Client) error {
	items, err := client.RecentlyPlayed(ctx, 50)
	if err != nil {
		return err
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	qtx := q.WithTx(tx)
	for _, it := range items {
		if err := qtx.UpsertArtist(ctx, database.UpsertArtistParams{
			ArtistID:   it.ArtistID,
			Name:       it.ArtistName,
			SpotifyUrl: it.ArtistURL,
		}); err != nil {
			return err
		}
		if err := qtx.UpsertAlbum(ctx, database.UpsertAlbumParams{
			AlbumID:    it.AlbumID,
			Name:       it.AlbumName,
			ArtistName: it.ArtistName,
			ImageUrl:   toNullString(it.AlbumImageURL),
			SpotifyUrl: toNullString(it.AlbumURL),
		}); err != nil {
			return err
		}
		if err := qtx.UpsertTrack(ctx, database.UpsertTrackParams{
			TrackID:    it.TrackID,
			AlbumID:    toNullString(it.AlbumID),
			ArtistID:   toNullString(it.ArtistID),
			Name:       it.TrackName,
			ArtistName: it.ArtistName,
			SpotifyUrl: it.TrackURL,
			Isrc:       toNullString(it.ISRC),
		}); err != nil {
			return err
		}
		if err := qtx.InsertPlay(ctx, database.InsertPlayParams{
			PlayedAt: it.PlayedAt,
			TrackID:  it.TrackID,
		}); err != nil {
			return err
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}

	missing, err := q.ListArtistsMissingImage(ctx, 50)
	if err != nil || len(missing) == 0 {
		return err
	}
	images, err := client.ArtistImages(ctx, missing)
	if err != nil {
		return err
	}
	for id, url := range images {
		if err := q.SetArtistImage(ctx, database.SetArtistImageParams{
			ArtistID: id,
			ImageUrl: toNullString(url),
		}); err != nil {
			return err
		}
	}
	return nil
}

func RefreshPreviews(ctx context.Context, _ *sql.DB, q *database.Queries, previews PreviewFetcher) error {
	return refreshPreviews(ctx, q, previews, false, slog.Default())
}

func refreshPreviews(ctx context.Context, q *database.Queries, previews PreviewFetcher, onlyUnfetched bool, logger *slog.Logger) error {
	if previews == nil {
		return nil
	}
	if logger == nil {
		logger = slog.Default()
	}

	var offset int64
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}

		cutoff := time.Now().Unix()
		if onlyUnfetched {
			cutoff = 0
		}
		due, err := q.ListTracksDueForPreview(ctx, database.ListTracksDueForPreviewParams{
			ExpiresAt: cutoff,
			Limit:     previewBatchSize,
			Offset:    offset,
		})
		if err != nil {
			return err
		}
		if len(due) == 0 {
			return nil
		}

		updated := 0
		failed := 0
		for _, t := range due {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			previewURL, err := previews.PreviewURL(ctx, t.Isrc.String, t.Name, t.ArtistName)
			if err != nil {
				logger.Warn("deezer preview lookup failed", "track_id", t.TrackID, "err", err)
				failed++
				continue
			}
			if err := q.SetPreview(ctx, database.SetPreviewParams{
				TrackID:    t.TrackID,
				PreviewUrl: toNullString(previewURL),
				ExpiresAt:  previewExpiresAt(previewURL, time.Now()),
			}); err != nil {
				logger.Warn("failed to persist track preview", "track_id", t.TrackID, "err", err)
				return err
			}
			updated++
		}

		// Stop once the final partial batch is processed, or if an outage made no progress.
		if len(due) < previewBatchSize || updated == 0 {
			return nil
		}
		// Advance past failing rows still at expires_at <= cutoff so healthy tracks behind them run.
		offset += int64(failed)
	}
}

// previewExpiresAt derives the cache expiry from Deezer's signed hdnea=exp
// query parameter (minus a safety buffer), falling back to a short TTL if absent.
// Missing previews (empty URL) retry after missingPreviewTTL.
func previewExpiresAt(previewURL string, now time.Time) int64 {
	if previewURL == "" {
		return now.Add(missingPreviewTTL).Unix()
	}
	if u, err := url.Parse(previewURL); err == nil {
		for _, part := range strings.Split(u.Query().Get("hdnea"), "~") {
			if raw, ok := strings.CutPrefix(part, "exp="); ok {
				if exp, err := strconv.ParseInt(raw, 10, 64); err == nil && exp > 0 {
					return exp - previewExpiryBuffer
				}
			}
		}
	}
	return now.Add(previewFallbackTTL).Unix()
}

func toNullString(s string) sql.NullString {
	return sql.NullString{String: s, Valid: s != ""}
}
