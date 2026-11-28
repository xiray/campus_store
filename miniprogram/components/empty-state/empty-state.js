Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    icon: { type: String, value: '·' },
    title: { type: String, value: '' },
    text: { type: String, value: '' },
    action: { type: String, value: '' },
  },
  methods: {
    onAction() {
      this.triggerEvent('action');
    },
  },
});
