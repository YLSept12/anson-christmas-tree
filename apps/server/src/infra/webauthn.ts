import {
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AdminPasskeyRecord } from './admin-store.js';

export interface VerifiedPasskeyRegistration {
  readonly verified: true;
  readonly credentialId: string;
  readonly publicKeyBase64Url: string;
  readonly counter: number;
  readonly transports: readonly string[];
}

export interface VerifiedPasskeyAuthentication {
  readonly verified: true;
  readonly credentialId: string;
  readonly newCounter: number;
}

export interface WebAuthnService {
  createRegistrationOptions(input: {
    readonly rpName: string;
    readonly rpID: string;
    readonly existingCredentials: readonly AdminPasskeyRecord[];
  }): Promise<PublicKeyCredentialCreationOptionsJSON>;
  verifyRegistration(input: {
    readonly response: unknown;
    readonly expectedChallenge: string;
    readonly expectedOrigin: readonly string[];
    readonly expectedRPID: string;
  }): Promise<VerifiedPasskeyRegistration | { readonly verified: false }>;
  createAuthenticationOptions(input: {
    readonly rpID: string;
    readonly allowCredentials: readonly AdminPasskeyRecord[];
  }): Promise<PublicKeyCredentialRequestOptionsJSON>;
  verifyAuthentication(input: {
    readonly response: unknown;
    readonly expectedChallenge: string;
    readonly expectedOrigin: readonly string[];
    readonly expectedRPID: string;
    readonly passkey: AdminPasskeyRecord;
  }): Promise<VerifiedPasskeyAuthentication | { readonly verified: false }>;
}

export function createSimpleWebAuthnService(): WebAuthnService {
  return {
    async createRegistrationOptions({ rpName, rpID, existingCredentials }) {
      return generateRegistrationOptions({
        rpName,
        rpID,
        userName: 'admin',
        userDisplayName: 'Tree Owner',
        attestationType: 'none',
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'preferred',
        },
        excludeCredentials: existingCredentials.map((cred) => ({
          id: cred.credentialId,
          transports: cred.transports,
        })),
      });
    },
    async verifyRegistration({ response, expectedChallenge, expectedOrigin, expectedRPID }) {
      const result = await verifyRegistrationResponse({
        response: response as RegistrationResponseJSON,
        expectedChallenge,
        expectedOrigin: [...expectedOrigin],
        expectedRPID,
        requireUserVerification: false,
      });
      if (!result.verified) return { verified: false };

      const { credential } = result.registrationInfo;
      return {
        verified: true,
        credentialId: credential.id,
        publicKeyBase64Url: Buffer.from(credential.publicKey).toString('base64url'),
        counter: credential.counter,
        transports: credential.transports ?? [],
      };
    },
    async createAuthenticationOptions({ rpID, allowCredentials }) {
      return generateAuthenticationOptions({
        rpID,
        userVerification: 'preferred',
        allowCredentials: allowCredentials.map((cred) => ({
          id: cred.credentialId,
          transports: cred.transports,
        })),
      });
    },
    async verifyAuthentication({
      response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID,
      passkey,
    }) {
      const result = await verifyAuthenticationResponse({
        response: response as AuthenticationResponseJSON,
        expectedChallenge,
        expectedOrigin: [...expectedOrigin],
        expectedRPID,
        requireUserVerification: false,
        credential: {
          id: passkey.credentialId,
          publicKey: new Uint8Array(Buffer.from(passkey.publicKey, 'base64url')),
          counter: passkey.counter,
          transports: passkey.transports,
        },
      });
      if (!result.verified) return { verified: false };
      return {
        verified: true,
        credentialId: result.authenticationInfo.credentialID,
        newCounter: result.authenticationInfo.newCounter,
      };
    },
  };
}
