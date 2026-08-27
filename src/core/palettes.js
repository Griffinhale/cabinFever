// Curated palettes. Pigment colors come in threes: `base` is the body, `rim`
// the darker contour at edges and seams, `wash` the pale value that stretched
// or thinned pigment fades toward. Marbling reads as marbling largely because
// those three move together.

export const palettes = [
  {
    name: 'traditional marbling',
    surface: '#f3ead8',
    grain: '#d8c6a8',
    pigments: [
      { base: '#173b62', rim: '#0b2138', wash: '#6f8fb0' },
      { base: '#7d2630', rim: '#42121a', wash: '#b96f68' },
      { base: '#c18a2f', rim: '#765119', wash: '#dfbd71' },
      { base: '#53673a', rim: '#2c381f', wash: '#9aa574' },
      { base: '#d9c8a4', rim: '#8f7650', wash: '#f2e6c9' },
    ],
  },
  {
    name: 'bright playful',
    surface: '#fbf2df',
    grain: '#e1cfaa',
    pigments: [
      { base: '#f0645f', rim: '#9e2d32', wash: '#ffaaa0' },
      { base: '#17a6a5', rim: '#08666d', wash: '#8bdad2' },
      { base: '#f3cf38', rim: '#a77c0d', wash: '#ffe988' },
      { base: '#8066c8', rim: '#46337d', wash: '#b9a6ed' },
      { base: '#2351c6', rim: '#142a77', wash: '#7e9dea' },
    ],
  },
  {
    name: 'subdued',
    surface: '#f1eadc',
    grain: '#d0c2aa',
    pigments: [
      { base: '#29313a', rim: '#11161b', wash: '#737b83' },
      { base: '#a85f47', rim: '#653225', wash: '#d7a18b' },
      { base: '#4f827f', rim: '#294a49', wash: '#9abcb7' },
      { base: '#d8c6a0', rim: '#856f49', wash: '#f0e4c4' },
      { base: '#b8733b', rim: '#70401f', wash: '#d6a06b' },
    ],
  },
  {
    name: 'monochrome ink',
    surface: '#f5f1e8',
    grain: '#cbc2b1',
    pigments: [
      { base: '#101b2a', rim: '#05090f', wash: '#657287' },
      { base: '#3e4855', rim: '#1b2129', wash: '#8b95a1' },
      { base: '#777a76', rim: '#3d403f', wash: '#babcb3' },
      { base: '#b6b7aa', rim: '#74786d', wash: '#deded2' },
    ],
  },
];

export const paletteByName = (name) => palettes.find((p) => p.name === name) || palettes[0];
