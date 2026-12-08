import {layoutTreemap} from './core/index.js';
import {escapeHtml as e} from './html.js';
import {icon} from './icons.js';

export const families = {
  vegetables: {name: 'Vegetables & fungi', color: '#79965e', ink: '#192314', motif: 'leaf'},
  fruit: {name: 'Fruit', color: '#ad4e62', ink: '#fff9ec', motif: 'orb'},
  grains: {name: 'Grains & starches', color: '#e9b757', ink: '#382913', motif: 'seed'},
  meat: {name: 'Meat', color: '#a74833', ink: '#fff9ec', motif: 'wave'},
  seafood: {name: 'Fish & seafood', color: '#7798aa', ink: '#172b38', motif: 'wave'},
  dairy_eggs: {name: 'Dairy & eggs', color: '#cec0db', ink: '#33263d', motif: 'wave'},
  legumes: {name: 'Legumes', color: '#bb895b', ink: '#2e2118', motif: 'seed'},
  nuts: {name: 'Nuts & seeds', color: '#b37b55', ink: '#211407', motif: 'seed'},
  fats: {name: 'Fats & oils', color: '#b5a45a', ink: '#332909', motif: 'wave'},
  herbs: {name: 'Herbs & spices', color: '#475f44', ink: '#fff9ec', motif: 'leaf'},
  liquids: {name: 'Liquids', color: '#a8b9bd', ink: '#223638', motif: 'wave'},
  sweeteners: {name: 'Sweeteners', color: '#c48345', ink: '#2d2014', motif: 'seed'},
  other: {name: 'Mixed ingredients', color: '#b1a0af', ink: '#352840', motif: 'seed'},
};

const familyAliases = {
  vegetable: 'vegetables', fungi: 'vegetables', fruits: 'fruit', grain: 'grains',
  starches: 'grains', fish: 'seafood', dairy: 'dairy_eggs', egg: 'dairy_eggs', eggs: 'dairy_eggs',
  legume: 'legumes', seeds: 'nuts',
  nuts_seeds: 'nuts', oil: 'fats', oils: 'fats', fats_oils: 'fats', spices: 'herbs',
  herbs_spices: 'herbs', liquid: 'liquids', sweetener: 'sweeteners', mixed: 'other',
};

const motifs = {
  leaf: '<path d="M15 94c22-51 56-65 100-72-6 40-29 67-85 63m-6 3c24-19 50-36 79-58m-55 43c-2-17 1-26 5-36m13 22c12 1 23 0 33-4M27 87C9 68 7 51 13 31c22 10 31 24 27 39"/>',
  orb: '<path d="M55 17c17-8 43 17 51 38 8 23-10 39-36 38-26-1-42-15-39-35 2-19 11-35 24-41Z"/><path d="M67 44c12 0 22 10 21 20-1 10-10 17-21 16-11-1-20-7-20-17-1-9 9-18 20-19Z"/>',
  wave: '<path d="M3 35c17 0 23-14 40-14s21 14 38 14 23-14 40-14M3 56c17 0 23-14 40-14s21 14 38 14 23-14 40-14M3 77c17 0 23-14 40-14s21 14 38 14 23-14 40-14"/>',
  seed: '<path d="M25 39c-9 4-5 18 5 20s19-5 16-13-13-11-21-7Zm35-18c-7 7-2 17 9 17s16-12 10-18-13-5-19 1Zm17 44c-4 8 4 18 15 16s14-12 9-18-19-6-24 2ZM37 77c-7 10 1 18 10 15 10-4 10-13 4-17s-11-2-14 2Z"/>',
  tomato: '<path d="M59 33c-28-14-51 5-49 29 1 22 26 35 53 34s52-15 52-36c0-21-23-41-50-27m-5-1c6-9 6-16 3-22m-1 22c8-8 17-10 26-7-8 3-12 7-14 12m-13-5c-8-7-17-8-26-4 8 2 13 5 16 10m11-5-1 11m-35 13c1-7 6-12 13-15"/>',
};

export function familyFor(id) {
  const family = Object.hasOwn(familyAliases, id) ? familyAliases[id] : id;
  return Object.hasOwn(families, family) ? families[family] : families.other;
}

export function blockLabel(block) {
  return `${ingredientName(block)}, ${ingredientPercent(block)}% (${familyFor(block.family).name})`;
}

function ingredientName(block) {
  return block.revealed ? block.name : 'Hidden ingredient';
}

function ingredientPercent(block) {
  const rounded = Math.round(block.proportion * 100);
  return rounded || (block.proportion > 0 ? '<1' : 0);
}

export function renderTileDetails(block, {highlight = false} = {}) {
  if (!block) return `<p class="tile-details tile-details-prompt">${icon('grid')}<span>Select a block to see its details.</span></p>`;
  const family = familyFor(block.family);
  return `<p class="tile-details${highlight ? ' tile-details-highlight' : ''}">
    <span class="swatch" style="--tile:${family.color}" aria-hidden="true"></span>
    <span class="tile-details-copy"><strong>${e(ingredientName(block))}</strong><span>${e(family.name)}</span></span>
    <span class="tile-details-share">${e(ingredientPercent(block))}%</span>
  </p>`;
}

export function renderTreemap(blocks, {selected, decorative = false, interactive = true} = {}) {
  if (blocks.length === 0) return '<p class="section-note">Ingredient proportions are unavailable.</p>';
  const sizes = layoutTreemap(blocks, {width: 100, height: 56});
  return `<div class="treemap" ${decorative || !interactive ? 'aria-hidden="true"' : 'role="group" aria-label="Ingredient proportions"'}>${sizes.map((block, index) => {
    const family = familyFor(block.family);
    const {x, y, width, height} = block;
    const horizontalGap = x + width < 99.99 ? 'var(--tile-gap)' : '0px';
    const verticalGap = y + height < 55.99 ? 'var(--tile-gap)' : '0px';
    const style = `--tile:${family.color};--tile-ink:${family.ink};left:${x}%;top:${y / .56}%;width:calc(${width}% - ${horizontalGap});height:calc(${height / .56}% - ${verticalGap})`;
    if (decorative) return `<div class="tile" style="${style}"></div>`;

    const featured = index === 0 && width > 30 && height > 30;
    const tileType = featured ? 'featured' : width < 5.7 || height < 5 ? 'mini' : width < 17 || height < 14 ? 'compact' : '';
    const motif = block.revealed && /\btomatoes?\b/i.test(block.name) ? motifs.tomato : motifs[family.motif];
    const inner = `${featured ? `<svg class="tile-motif" viewBox="0 0 125 104" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">${motif}</svg>` : ''}
      <span class="tile-inner" aria-hidden="true"><strong>${e(ingredientPercent(block))}<span>%</span></strong>
      <span class="tile-name">${block.revealed ? '' : icon('lock')}<span>${e(block.revealed ? block.name : 'Hidden')}</span></span></span>`;
    if (!interactive) return `<div class="tile ${tileType}" style="${style}">${inner}</div>`;
    return `<button type="button" class="tile ${tileType}" data-block="${e(block.id)}" aria-pressed="${String(selected === block.id)}" aria-label="${e(blockLabel(block))}" style="${style}">${inner}</button>`;
  }).join('')}</div>`;
}

export function renderKey() {
  return `<p>Colour shows the ingredient family. Select a block to read its family and share of the recipe.</p>
    <ul class="key-list">${Object.values(families).map(family =>
      `<li><span class="swatch" style="--tile:${family.color}"></span>${e(family.name)}</li>`).join('')}</ul>`;
}
