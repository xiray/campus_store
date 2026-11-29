/*
 * 录音管理器单例。
 *
 * wx.getRecorderManager() 返回全局唯一对象，且 onStop / onError 没有对应的
 * off 接口；反复进出聊天页如果每次都注册回调，会叠加多个监听。这里只在
 * 第一次创建时注册一次，再把事件转给“当前聊天页”设置的回调。
 */
let recorder = null;
const handlers = { stop: null, error: null };

function get() {
  if (!recorder) {
    recorder = wx.getRecorderManager();
    recorder.onStop((res) => {
      if (handlers.stop) handlers.stop(res);
    });
    recorder.onError((err) => {
      if (handlers.error) handlers.error(err);
    });
  }
  return recorder;
}

function bind(onStop, onError) {
  handlers.stop = onStop;
  handlers.error = onError;
}

function unbind() {
  handlers.stop = null;
  handlers.error = null;
}

module.exports = {
  get,
  bind,
  unbind,
};
