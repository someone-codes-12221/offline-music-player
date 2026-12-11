package com.localaudio.player;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@CapacitorPlugin(
    name = "LocalAudio",
    permissions = {
        @Permission(
            alias = "audio",
            strings = { Manifest.permission.READ_MEDIA_AUDIO }
        ),
        @Permission(
            alias = "storage",
            strings = { Manifest.permission.READ_EXTERNAL_STORAGE }
        )
    }
)
public class LocalAudioPlugin extends Plugin {

    private String activePermissionAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "audio" : "storage";
    }

    private boolean hasAudioPermission() {
        return getPermissionState(activePermissionAlias()) == PermissionState.GRANTED;
    }

    @PluginMethod
    public void checkAudioPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("status", hasAudioPermission() ? "granted" : "denied");
        call.resolve(result);
    }

    @PluginMethod
    public void requestAudioPermission(PluginCall call) {
        if (hasAudioPermission()) {
            JSObject result = new JSObject();
            result.put("status", "granted");
            call.resolve(result);
            return;
        }
        requestPermissionForAlias(activePermissionAlias(), call, "audioPermissionCallback");
    }

    @PermissionCallback
    private void audioPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("status", hasAudioPermission() ? "granted" : "denied");
        call.resolve(result);
    }

    @PluginMethod
    public void pickMusicFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "pickFolderResult");
    }

    @ActivityCallback
    private void pickFolderResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        Uri treeUri = result.getData().getData();
        try {
            getContext().getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (Exception ignored) {
            // Some document providers do not support persistable permissions.
        }

        String volumeId = "primary";
        String relativePath = "";
        try {
            String docId = DocumentsContract.getTreeDocumentId(treeUri);
            if (docId != null) {
                int colonIndex = docId.indexOf(':');
                if (colonIndex >= 0) {
                    volumeId = docId.substring(0, colonIndex);
                    relativePath = docId.substring(colonIndex + 1);
                } else {
                    relativePath = docId;
                }
            }
        } catch (Exception ignored) {
            // Fall back to empty relativePath.
        }

        relativePath = trimSlashes(relativePath);
        String name = "Internal Storage";
        if (!relativePath.isEmpty()) {
            int lastSlash = relativePath.lastIndexOf('/');
            name = lastSlash >= 0 ? relativePath.substring(lastSlash + 1) : relativePath;
        } else if (!"primary".equalsIgnoreCase(volumeId)) {
            name = volumeId;
        }

        JSObject response = new JSObject();
        response.put("cancelled", false);
        response.put("uri", treeUri.toString());
        response.put("name", name);
        response.put("relativePath", relativePath);
        response.put("volumeId", volumeId);
        call.resolve(response);
    }

    @PluginMethod
    public void scanDeviceAudio(PluginCall call) {
        if (!hasAudioPermission()) {
            call.reject("Audio library permission has not been granted.");
            return;
        }

        final String relativePath = call.getString("relativePath", null);
        final String volumeId = call.getString("volumeId", "primary");

        new Thread(() -> {
            try {
                JSArray tracks = queryDeviceAudio(relativePath, volumeId);
                JSObject result = new JSObject();
                result.put("tracks", tracks);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Failed to scan device audio: " + error.getMessage(), error);
            }
        }).start();
    }

    @PluginMethod
    public void getAlbumArtwork(PluginCall call) {
        long albumId = call.getLong("albumId", -1L);
        String contentUriStr = call.getString("contentUri", "");
        if (albumId <= 0 && (contentUriStr == null || contentUriStr.isEmpty())) {
            call.resolve(new JSObject());
            return;
        }

        new Thread(() -> {
            JSObject result = new JSObject();
            try {
                Bitmap bitmap = loadArtworkBitmap(albumId, contentUriStr);
                if (bitmap != null) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out);
                    bitmap.recycle();
                    String base64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
                    result.put("base64", base64);
                    result.put("mimeType", "image/jpeg");
                }
            } catch (Exception ignored) {
                // Missing/corrupted embedded artwork is safe to ignore.
            }
            call.resolve(result);
        }).start();
    }

    private Bitmap loadArtworkBitmap(long albumId, String contentUriStr) {
        ContentResolver resolver = getContext().getContentResolver();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && contentUriStr != null && !contentUriStr.isEmpty()) {
            try {
                return resolver.loadThumbnail(Uri.parse(contentUriStr), new Size(480, 480), null);
            } catch (Exception ignored) {
                // Fall back to album art content URI.
            }
        }
        if (albumId > 0) {
            Uri artUri = ContentUris.withAppendedId(Uri.parse("content://media/external/audio/albumart"), albumId);
            try (InputStream stream = resolver.openInputStream(artUri)) {
                if (stream != null) {
                    return BitmapFactory.decodeStream(stream);
                }
            } catch (Exception ignored) {
                return null;
            }
        }
        return null;
    }

    private static String trimSlashes(String value) {
        if (value == null) return "";
        int start = 0;
        int end = value.length();
        while (start < end && value.charAt(start) == '/') start++;
        while (end > start && value.charAt(end - 1) == '/') end--;
        return value.substring(start, end);
    }

    private static boolean matchesSelectedFolder(
        String filePath,
        String rowRelativePath,
        String targetRelativePath,
        String targetVolumeId
    ) {
        if (targetRelativePath == null) return true;
        String normalizedTarget = trimSlashes(targetRelativePath);
        String expectedRelPrefix = normalizedTarget.isEmpty() ? "" : (normalizedTarget + "/").toLowerCase(Locale.ROOT);

        if (rowRelativePath != null && !rowRelativePath.isEmpty()) {
            String normalizedRowRel = trimSlashes(rowRelativePath).toLowerCase(Locale.ROOT) + "/";
            if (expectedRelPrefix.isEmpty() || normalizedRowRel.startsWith(expectedRelPrefix)) {
                return true;
            }
        }

        if (filePath != null && !filePath.isEmpty()) {
            String volume = (targetVolumeId == null || targetVolumeId.isEmpty()) ? "primary" : targetVolumeId;
            String basePath = "primary".equalsIgnoreCase(volume)
                ? Environment.getExternalStorageDirectory().getAbsolutePath()
                : "/storage/" + volume;
            String expectedPathPrefix = (normalizedTarget.isEmpty()
                ? basePath + "/"
                : basePath + "/" + normalizedTarget + "/").toLowerCase(Locale.ROOT);
            if (filePath.toLowerCase(Locale.ROOT).startsWith(expectedPathPrefix)) {
                return true;
            }
        }

        return false;
    }

    private JSArray queryDeviceAudio(String targetRelativePath, String targetVolumeId) {
        JSArray tracks = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        Uri collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;

        List<String> projectionList = new ArrayList<>();
        projectionList.add(MediaStore.Audio.Media._ID);
        projectionList.add(MediaStore.Audio.Media.TITLE);
        projectionList.add(MediaStore.Audio.Media.ARTIST);
        projectionList.add(MediaStore.Audio.Media.ALBUM);
        projectionList.add(MediaStore.Audio.Media.TRACK);
        projectionList.add(MediaStore.Audio.Media.YEAR);
        projectionList.add(MediaStore.Audio.Media.DURATION);
        projectionList.add(MediaStore.Audio.Media.DATA);
        projectionList.add(MediaStore.Audio.Media.DISPLAY_NAME);
        projectionList.add(MediaStore.Audio.Media.MIME_TYPE);
        projectionList.add(MediaStore.Audio.Media.SIZE);
        projectionList.add(MediaStore.Audio.Media.DATE_MODIFIED);
        projectionList.add(MediaStore.Audio.Media.ALBUM_ID);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            projectionList.add(MediaStore.Audio.Media.RELATIVE_PATH);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            projectionList.add(MediaStore.Audio.Media.ALBUM_ARTIST);
        }

        String selection = MediaStore.Audio.Media.IS_MUSIC + " != 0 AND " + MediaStore.Audio.Media.SIZE + " > 4096";
        String sortOrder = MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC";

        try (Cursor cursor = resolver.query(
            collection,
            projectionList.toArray(new String[0]),
            selection,
            null,
            sortOrder
        )) {
            if (cursor == null) return tracks;

            int idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
            int titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
            int artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
            int albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM);
            int trackCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK);
            int yearCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR);
            int durationCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);
            int dataCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATA);
            int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME);
            int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE);
            int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE);
            int modCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_MODIFIED);
            int albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID);
            int relPathCol = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? cursor.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH)
                : -1;
            int albumArtistCol = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? cursor.getColumnIndex(MediaStore.Audio.Media.ALBUM_ARTIST)
                : -1;

            while (cursor.moveToNext()) {
                long mediaId = cursor.getLong(idCol);
                String filePath = cursor.getString(dataCol);
                String displayName = cursor.getString(nameCol);
                if ((filePath == null || filePath.isEmpty()) && (displayName == null || displayName.isEmpty())) {
                    continue;
                }
                String rowRelativePath = relPathCol >= 0 ? cursor.getString(relPathCol) : null;
                if (!matchesSelectedFolder(filePath, rowRelativePath, targetRelativePath, targetVolumeId)) {
                    continue;
                }

                Uri contentUri = ContentUris.withAppendedId(collection, mediaId);
                int rawTrack = cursor.getInt(trackCol);
                int discNumber = rawTrack >= 1000 ? rawTrack / 1000 : 1;
                int trackNumber = rawTrack >= 1000 ? rawTrack % 1000 : rawTrack;

                JSObject item = new JSObject();
                item.put("id", "android-media-" + mediaId);
                item.put("mediaId", mediaId);
                item.put("contentUri", contentUri.toString());
                item.put("filePath", filePath != null ? filePath : "");
                item.put("fileName", displayName != null ? displayName : "");
                item.put("title", cursor.getString(titleCol));
                item.put("artist", cursor.getString(artistCol));
                item.put("album", cursor.getString(albumCol));
                item.put("albumArtist", albumArtistCol >= 0 ? cursor.getString(albumArtistCol) : "");
                if (trackNumber > 0) item.put("trackNumber", trackNumber);
                if (discNumber > 1) item.put("discNumber", discNumber);
                int year = cursor.getInt(yearCol);
                if (year > 0) item.put("year", year);
                item.put("durationMs", cursor.getLong(durationCol));
                item.put("mimeType", cursor.getString(mimeCol));
                item.put("fileSize", cursor.getLong(sizeCol));
                item.put("modifiedSeconds", cursor.getLong(modCol));
                item.put("albumId", cursor.getLong(albumIdCol));

                tracks.put(item);
            }
        }

        return tracks;
    }
}
