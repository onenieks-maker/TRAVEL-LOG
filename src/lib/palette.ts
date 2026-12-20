export const BRIGHT = ['#0EA5E9', '#14B8A6', '#F59E0B', '#FB7185', '#8B5CF6', '#10B981', '#F97316', '#EC4899', '#06B6D4', '#84CC16'];

export const GRADS = [
  'linear-gradient(135deg,#0EA5E9,#14B8A6)',
  'linear-gradient(135deg,#FB7185,#F59E0B)',
  'linear-gradient(135deg,#8B5CF6,#F43F5E)',
  'linear-gradient(135deg,#10B981,#0EA5E9)',
  'linear-gradient(135deg,#FBBF24,#F97316)',
  'linear-gradient(135deg,#EC4899,#8B5CF6)',
];

export function hashIndex(s: string, mod: number): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % mod;
}

export function colorFor(key: string): string {
  return BRIGHT[hashIndex(key || 'x', BRIGHT.length)];
}

export function gradFor(key: string): string {
  return GRADS[hashIndex(key || 'x', GRADS.length)];
}

import type { ExpenseCategory } from '../types';

export const EXPENSE_META: Record<ExpenseCategory, { emoji: string; color: string }> = {
  식비: { emoji: '🍽️', color: '#F59E0B' },
  교통: { emoji: '🚌', color: '#0EA5E9' },
  숙박: { emoji: '🏨', color: '#8B5CF6' },
  항공: { emoji: '✈️', color: '#F43F5E' },
  입장료: { emoji: '🎟️', color: '#14B8A6' },
  쇼핑: { emoji: '🛍️', color: '#EC4899' },
  기타: { emoji: '📦', color: '#64748B' },
};

export const EXPENSE_CATEGORIES: ExpenseCategory[] = ['식비', '교통', '숙박', '항공', '입장료', '쇼핑', '기타'];

export const ITINERARY_TYPES: { id: string; label: string; emoji: string }[] = [
  { id: 'activity', label: '관광', emoji: '📸' },
  { id: 'food', label: '식사', emoji: '🍜' },
  { id: 'move', label: '이동', emoji: '🚆' },
  { id: 'stay', label: '숙소', emoji: '🛏️' },
  { id: 'flight', label: '항공', emoji: '✈️' },
  { id: 'other', label: '기타', emoji: '📌' },
];
