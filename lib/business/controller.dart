import 'package:flutter/foundation.dart';
import 'models.dart';
import 'repository.dart';

enum BusinessStage { restoring, login, chooseContext, ready, restoreFailed }
class BusinessController extends ChangeNotifier {
  final BusinessRepository repository;
  BusinessStage stage = BusinessStage.restoring;
  BusinessProfile? profile;
  WorkContext? context;
  String? error;
  bool busy = false;
  int _generation = 0;
  BusinessController(this.repository);
  Future<void> restore() async {
    final generation = ++_generation;
    stage = BusinessStage.restoring; error = null; notifyListeners();
    try { final restored = await repository.restore(); if (generation != _generation) return; profile = restored; stage = profile == null ? BusinessStage.login : BusinessStage.chooseContext; }
    catch (_) { if (generation != _generation) return; error = 'تعذر استعادة الجلسة. تحقق من الاتصال ثم أعد المحاولة.'; stage = BusinessStage.restoreFailed; }
    notifyListeners();
  }
  Future<void> login(String identifier, String password) async {
    if (busy) return;
    final generation = ++_generation;
    busy = true; error = null; notifyListeners();
    try { final result = await repository.login(identifier, password); if (generation != _generation) return; profile = result; context = null; stage = BusinessStage.chooseContext; }
    catch (e) { if (generation == _generation) error = e is BusinessFailure ? e.message : 'تعذر تسجيل الدخول. حاول مجددًا.'; }
    finally { busy = false; notifyListeners(); }
  }
  void choose(WorkContext value) {
    if (!(profile?.contexts.any((c) => identical(c, value)) ?? false)) throw StateError('Unknown membership');
    _generation++; context = value; stage = BusinessStage.ready; error = null; notifyListeners();
  }
  Future<void> switchContext() async {
    _generation++; context = null; stage = BusinessStage.restoring; notifyListeners();
    await restore(); // Reload current memberships; removed staff access cannot stay cached.
  }
  Future<Map<String, dynamic>> read(String path, {Map<String, dynamic>? query}) async {
    final selected = context, generation = _generation;
    if (selected == null) throw const BusinessFailure('اختر جهة العمل.');
    try {
      final result = await repository.get(path, selected, query: query);
      if (generation != _generation || !identical(context, selected)) throw const BusinessFailure('تم تغيير جهة العمل.');
      return result;
    } on BusinessFailure catch (e) {
      if (e.status == 401 && generation == _generation) { _generation++; context = null; profile = null; stage = BusinessStage.login; notifyListeners(); }
      rethrow;
    }
  }
  Future<void> logout() async {
    _generation++; context = null; profile = null; error = null; stage = BusinessStage.login; notifyListeners();
    try { await repository.logout(); } catch (_) { error = 'تعذر مسح الجلسة من الجهاز. أعد المحاولة.'; notifyListeners(); }
  }
  Future<Uint8List> download(String path) async {
    final selected = context, generation = _generation;
    if (selected == null) throw const BusinessFailure('اختر جهة العمل.');
    final result = await repository.download(path, selected);
    if (generation != _generation || !identical(context, selected)) throw const BusinessFailure('تم تغيير جهة العمل.');
    return result;
  }
  Future<String> uploadImage(Uint8List bytes) async {
    final selected = context, generation = _generation;
    if (selected == null) throw const BusinessFailure('اختر جهة العمل.');
    final result = await repository.uploadImage(bytes, selected);
    if (generation != _generation || !identical(context, selected)) throw const BusinessFailure('تم تغيير جهة العمل.');
    return result;
  }
  Future<Map<String, dynamic>> write(String path, Map<String, dynamic> body) async {
    final selected = context, generation = _generation;
    if (selected == null) throw const BusinessFailure('اختر جهة العمل.');
    try {
      final result = await repository.post(path, selected, body);
      if (generation != _generation || !identical(context, selected)) throw const BusinessFailure('تم تغيير جهة العمل.');
      return result;
    } on BusinessFailure catch (e) {
      if (e.status == 401 && generation == _generation) { _generation++; context = null; profile = null; stage = BusinessStage.login; notifyListeners(); }
      rethrow;
    }
  }
}
