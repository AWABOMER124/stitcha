import 'package:flutter/material.dart';
import 'business/app.dart';
import 'business/controller.dart';
import 'business/repository.dart';
void main() {
  WidgetsFlutterBinding.ensureInitialized();
  if (!const bool.fromEnvironment('WASLA_BUSINESS')) {
    throw StateError('Build the business entry point with WASLA_BUSINESS=true.');
  }
  final controller = BusinessController(BusinessApi());
  runApp(WaslaBusinessApp(controller: controller));
  controller.restore();
}
