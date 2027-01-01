import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import nacl from 'tweetnacl';
import TcpSocket from 'react-native-tcp-socket';
import {
  RTCIceCandidate,
  RTCPeerConnection,
  RTCSessionDescription,
} from 'react-native-webrtc';
import guardia from '../modules/guardia';
import { Door, Listener } from './core/door';
import { Rtc } from './core/rtc';
import { SocketLike, randomId } from './core/protocol';

// Da chiamare prima di generare qualunque chiave: Hermes non ha un generatore suo.
nacl.setPRNG((x, n) => {
  const bytes = Crypto.getRandomBytes(n);
  for (let i = 0; i < n; i++) x[i] = bytes[i]!;
});

export const rtc: Rtc = {
  // Nessun server esterno: i telefoni si trovano solo sulla rete locale.
  createPeer: () => new RTCPeerConnection({ iceServers: [] }),
  description: (type, sdp) => new RTCSessionDescription({ type, sdp }),
  candidate: (c) => new RTCIceCandidate(c),
};

export const connectTcp = (host: string, port: number): SocketLike =>
  TcpSocket.createConnection({ host, port, connectTimeout: 5000 }, () => {}) as unknown as SocketLike;

const listenOn = (port: number, onSocket: (s: SocketLike) => void) =>
  new Promise<Listener>((resolve, reject) => {
    const server = TcpSocket.createServer((s) => onSocket(s as unknown as SocketLike));
    server.on('error', reject);
    server.listen({ port, host: '0.0.0.0' }, () => {
      const address = server.address();
      const actual = address && typeof address === 'object' ? address.port : port;
      resolve({ port: actual || port, close: () => server.close() });
    });
  });

/** Porta fissa se libera, altrimenti una qualunque: il QR riporta quella vera. */
export const openMainDoor = (onSocket: (s: SocketLike) => void): Promise<Door> =>
  Door.open(
    () => listenOn(47650, onSocket).catch(() => listenOn(49152 + Math.floor(Math.random() * 16000), onSocket)),
    (port) => listenOn(port, onSocket),
    () => guardia.networkId(),
  );

export const openDoor = (port: number, onSocket: (s: SocketLike) => void): Promise<Door> =>
  Door.open(() => listenOn(port, onSocket), (same) => listenOn(same, onSocket), () => guardia.networkId());

export async function deviceId(): Promise<string> {
  const saved = await SecureStore.getItemAsync('id').catch(() => null);
  if (saved) return saved;
  const id = randomId();
  await SecureStore.setItemAsync('id', id).catch(() => {});
  return id;
}

export const loadPairing = () => SecureStore.getItemAsync('pairing').catch(() => null);
export const savePairing = (code: string) => SecureStore.setItemAsync('pairing', code).catch(() => {});
