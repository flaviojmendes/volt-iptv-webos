module.exports = {
  plugins: {
    tailwindcss: {},
    'postcss-preset-env': {
      browsers: 'chrome >= 53',
      stage: 2,
      autoprefixer: {
        flexbox: 'no-2009',
        grid: 'autoplace',
      },
      features: {
        'custom-properties': {
          preserve: true,
        },
        'color-functional-notation': true,
        'hexadecimal-alpha-notation': true,
        'nesting-rules': true,
        'gap-properties': true,
      },
    },
  },
};
