/**
 * LG webOS TV Runtime Bridge & Safe Desktop Shim
 * Provides a consistent window.webOS interface across LG webOS 4.0–26 hardware
 * and standard desktop browsers during development.
 */
(function (global) {
  if (global.webOS && typeof global.webOS.platformBack === 'function') {
    return;
  }

  var isWebOSUA = /Web0S|webOS|LG Browser|NetCast/i.test(navigator.userAgent || '');

  global.webOS = global.webOS || {
    platform: {
      tv: isWebOSUA,
    },
    platformBack: function () {
      if (global.PalmSystem && typeof global.PalmSystem.platformBack === 'function') {
        global.PalmSystem.platformBack();
      } else if (typeof global.close === 'function') {
        global.close();
      }
    },
    deviceInfo: function (cb) {
      if (typeof cb === 'function') {
        cb({
          modelName: isWebOSUA ? 'LG webOS Smart TV' : 'Desktop TV Simulator',
          sdkVersion: isWebOSUA ? 'webOS TV' : 'Browser Preview',
          screenWidth: global.innerWidth || 1920,
          screenHeight: global.innerHeight || 1080,
          uhd: true,
        });
      }
    },
    keyboard: {
      isShowing: function () {
        return false;
      },
    },
  };
})(window);
