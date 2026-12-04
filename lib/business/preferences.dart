import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

class BusinessPreferences extends ChangeNotifier {
  Locale locale = const Locale('ar');
  ThemeMode themeMode = ThemeMode.system;
  SharedPreferences? _storage;
  Future<void> load() async {
    _storage = await SharedPreferences.getInstance();
    locale = Locale(_storage!.getString('business_language') == 'en' ? 'en' : 'ar');
    themeMode = ThemeMode.values.firstWhere((m) => m.name == _storage!.getString('business_theme'), orElse: () => ThemeMode.system);
    notifyListeners();
  }
  Future<void> language(String value) async {
    locale = Locale(value == 'en' ? 'en' : 'ar'); notifyListeners();
    await _storage?.setString('business_language', locale.languageCode);
  }
  Future<void> appearance(ThemeMode value) async {
    themeMode = value; notifyListeners();
    await _storage?.setString('business_theme', value.name);
  }
}

class BusinessPreferencesScope extends InheritedNotifier<BusinessPreferences> {
  const BusinessPreferencesScope({super.key, required BusinessPreferences preferences, required super.child}) : super(notifier: preferences);
  static BusinessPreferences of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<BusinessPreferencesScope>()!.notifier!;
}
