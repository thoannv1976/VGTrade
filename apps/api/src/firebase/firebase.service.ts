import { Inject, Injectable } from '@nestjs/common';
import { type App, getApps, initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth } from 'firebase-admin/auth';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { APP_ENV, type AppEnv } from '../config/env.js';

/**
 * Firebase Admin SDK wrapper. Uses Application Default Credentials on Cloud Run and the
 * emulators locally (FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST).
 *
 * NOTE: the Admin SDK bypasses Security Rules – every caller must authorize first.
 */
@Injectable()
export class FirebaseService {
  readonly app: App;
  private db?: Firestore;

  readonly bucketName: string;

  constructor(@Inject(APP_ENV) env: AppEnv) {
    this.bucketName = env.FIREBASE_STORAGE_BUCKET ?? `${env.FIREBASE_PROJECT_ID}.appspot.com`;
    this.app =
      getApps()[0] ??
      initializeApp({ projectId: env.FIREBASE_PROJECT_ID, storageBucket: this.bucketName });
  }

  get bucket() {
    return getStorage(this.app).bucket(this.bucketName);
  }

  /** Download URL for an object under /public (readable by anyone per storage.rules). */
  publicUrl(path: string): string {
    const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST
      ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}`
      : 'https://firebasestorage.googleapis.com';
    return `${host}/v0/b/${this.bucketName}/o/${encodeURIComponent(path)}?alt=media`;
  }

  get auth(): Auth {
    return getAuth(this.app);
  }

  get firestore(): Firestore {
    if (!this.db) {
      this.db = getFirestore(this.app);
      try {
        this.db.settings({ ignoreUndefinedProperties: true });
      } catch {
        // settings() may only be called once per process; already applied.
      }
    }
    return this.db;
  }
}
