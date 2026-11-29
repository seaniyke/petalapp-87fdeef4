(function () {
  // The site's initial child layout redirect can run before its router subscribes.
  // Notify once after mounting, without changing the destination or auth state.
  if (location.origin !== 'https://getmonex.app' || location.pathname !== '/') return;
  var originalReplace = history.replaceState;
  var pending = false;
  history.replaceState = function (state, title, url) {
    var result = originalReplace.apply(this, arguments);
    if (!pending && url != null && location.pathname !== '/') {
      pending = true;
      setTimeout(function () {
        window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      }, 0);
    }
    return result;
  };
})();