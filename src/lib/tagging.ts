import type { Tag } from '../types';

const stopWords = ['的', '了', '是', '在', '和', '有', '我', '你', '他', '她', '它'];

export const extractKeywords = (text: string) => {
  return text
    .split(/[\s，。、！？,.?!]/)
    .filter((word) => word.length > 1 && !stopWords.includes(word));
};

export const recommendTags = (tags: Tag[], title: string, transcript: string) => {
  if (!tags.length) return [] as Tag[];
  const normalizedTitle = title.toLowerCase();
  const keywords = extractKeywords(transcript.toLowerCase());

  const scored = tags.map((tag) => {
    const tagName = tag.name.toLowerCase();
    let score = 0;
    if (normalizedTitle.includes(tagName)) {
      score += 10;
    }
    keywords.forEach((keyword) => {
      if (keyword.includes(tagName) || tagName.includes(keyword)) {
        score += 5;
      }
    });
    return { tag, score };
  });

  return scored
    .filter((item) => item.score > 5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((item) => item.tag);
};

export const splitTagName = (name: string) => {
  const normalized = name.trim();
  if (!normalized) {
    return { group: '', label: '' };
  }
  const separators = ['/', ':'];
  for (const separator of separators) {
    if (normalized.includes(separator)) {
      const [group, ...rest] = normalized.split(separator);
      return { group: group.trim(), label: rest.join(separator).trim() };
    }
  }
  return { group: '默认', label: normalized };
};

export const buildTagName = (group: string, label: string) => {
  const trimmedLabel = label.trim();
  if (!trimmedLabel) return '';
  const trimmedGroup = group.trim();
  if (!trimmedGroup || trimmedGroup === '默认') {
    return trimmedLabel;
  }
  return `${trimmedGroup}/${trimmedLabel}`;
};
