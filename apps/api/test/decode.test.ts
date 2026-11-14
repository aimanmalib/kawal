import { encodeAbiParameters, encodeErrorResult, encodeFunctionData, maxUint256, parseAbi, toEventSelector, padHex } from 'viem';
import { describe, expect, it } from 'vitest';
import { erc20Abi, errorAbi } from '../src/engine/abi.js';
import { decodeCall, decodeLog, decodeRevert } from '../src/engine/decode.js';

const A = '0x1111111111111111111111111111111111111111';
const B = '0x2222222222222222222222222222222222222222';

describe('decode', () => {
  it('names built-in calls and common signatures', () => {
    const approve = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [A, maxUint256] });
    expect(decodeCall(approve)).toEqual({ name: 'approve', args: [A, maxUint256.toString()] });
    const pause = encodeFunctionData({ abi: parseAbi(['function pause()']), functionName: 'pause' });
    expect(decodeCall(pause)?.name).toBe('pause');
    expect(decodeCall('0xdeadbeef')).toBeNull();
    expect(decodeCall('0x')).toBeNull();
  });

  it('prefers the contract ABI from the explorer', () => {
    const own = parseAbi(['function approve(address who, uint256 howMuch) returns (bool)']);
    const data = encodeFunctionData({ abi: own, functionName: 'approve', args: [A, 5n] });
    expect(decodeCall(data, own)).toEqual({ name: 'approve', args: [A, '5'] });
  });

  it('tells ERC-20 and ERC-721 Transfer apart by indexed topics', () => {
    const topic = toEventSelector('Transfer(address,address,uint256)');
    const erc20 = { address: A, topics: [topic, padHex(A), padHex(B)], data: encodeAbiParameters([{ type: 'uint256' }], [7n]) };
    expect(decodeLog(erc20)).toEqual({ name: 'Transfer', args: { from: A, to: B, value: '7' } });
    const erc721 = { address: A, topics: [topic, padHex(A), padHex(B), padHex('0x09')], data: '0x' };
    expect(decodeLog(erc721)).toEqual({ name: 'Transfer', args: { from: A, to: B, tokenId: '9' } });
    expect(decodeLog({ address: A, topics: [padHex('0x01')], data: '0x' })).toBeNull();
  });

  it('decodes Error(string), Panic and custom errors; keeps unknown data as hex', () => {
    expect(decodeRevert(encodeErrorResult({ abi: errorAbi, errorName: 'Error', args: ['too little received'] }))).toBe('too little received');
    expect(decodeRevert(encodeErrorResult({ abi: errorAbi, errorName: 'Panic', args: [0x11n] }))).toBe('Panic(0x11)');
    const own = parseAbi(['error SlippageExceeded(uint256 got, uint256 min)']);
    expect(decodeRevert(encodeErrorResult({ abi: own, errorName: 'SlippageExceeded', args: [1n, 2n] }), own)).toBe('SlippageExceeded(1, 2)');
    expect(decodeRevert('0x12345678')).toBe('0x12345678');
    expect(decodeRevert('0x')).toBeNull();
  });
});
